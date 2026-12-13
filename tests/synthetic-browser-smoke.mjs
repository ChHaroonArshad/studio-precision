import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdtemp, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

async function waitFor(read, label, timeout = 25000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const result = await read();
    if (result) return result;
    await delay(150);
  }
  throw new Error("Synthetic browser timed out at " + label);
}

export async function verifySyntheticBrowser({ origin, workspace, invitedPath, attendanceSettingsPath, memberIntakePath, operations, email, password, onStage, onBrowserErrors }) {
  assert.equal(new URL(origin).hostname,"127.0.0.1");
  assert(/^\/signup\/join#[a-f0-9]{64}$/.test(invitedPath));
  const executable = ["C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].find(existsSync);
  assert(executable,"Chromium browser unavailable on the Windows runner");
  const profile = await mkdtemp(join(workspace,"browser-"));
  const proxy = createServer((_,response)=>{ response.writeHead(403); response.end(); });
  proxy.on("connect",(_request,socket)=>socket.destroy());
  proxy.listen(0,"127.0.0.1");
  await once(proxy,"listening");
  const chrome = spawn(executable,["--headless=new","--no-first-run","--disable-extensions","--disable-background-networking",
    "--disable-component-update","--disable-quic","--remote-debugging-port=0","--remote-debugging-address=127.0.0.1",
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
    "--proxy-server=http://127.0.0.1:"+proxy.address().port,"--user-data-dir="+profile,"about:blank"],{
    windowsHide:true,stdio:"ignore",
  });
  let socket;
  try {
    const port = await waitFor(async()=>{
      const file=await readFile(join(profile,"DevToolsActivePort"),"utf8").catch(()=>null);
      const value=file?.split(/\r?\n/)[0];
      return value && /^[0-9]{1,5}$/.test(value) ? value : null;
    },"browser launch");
    const targets = await (await fetch("http://127.0.0.1:"+port+"/json/list",{signal:AbortSignal.timeout(5000)})).json();
    const endpoint = new URL(targets.find(target=>target.type==="page").webSocketDebuggerUrl);
    assert.equal(endpoint.origin,"ws://127.0.0.1:"+port);
    socket = new WebSocket(endpoint);
    await waitFor(()=>socket.readyState===WebSocket.OPEN,"browser connection");
    const pending = new Map();
    let next=0, errors=0, browserStage="startup";
    const errorCategories=new Map();
    const enter=value=>{ browserStage=value; onStage(value); };
    socket.addEventListener("message",event=>{
      const reply=JSON.parse(event.data);
      if (reply.id) pending.get(reply.id)?.(reply);
      const exception=reply.method==="Runtime.exceptionThrown";
      if (exception || (reply.method==="Runtime.consoleAPICalled"&&reply.params.type==="error")) {
        errors++;
        const details=reply.params.exceptionDetails;
        const description=exception ? details?.exception?.description ?? details?.text ?? "" :
          reply.params.args.map(arg=>arg.description ?? (typeof arg.value==="string" ? arg.value : "")).join(" ");
        // Export a fixed category and runner stage without exposing messages, URLs or arguments.
        const category=/hydrat|react error #(?:418|423|425)/i.test(description) ? "hydration"
          : /network|failed to fetch|net::/i.test(description) ? "network"
            : /unhandled|promise rejection/i.test(description) ? "promise"
              : exception ? "exception" : "console_error";
        const key=browserStage+":"+category;
        errorCategories.set(key,(errorCategories.get(key)??0)+1);
      }
    });
    const send = (method,params={})=>new Promise((resolve,reject)=>{
      const id=++next;
      const timer=setTimeout(()=>{ pending.delete(id); reject(new Error("Browser command timed out at "+method)); },12000);
      pending.set(id,reply=>{
        clearTimeout(timer); pending.delete(id);
        if (reply.error) reject(new Error("Browser command failed at "+method));
        else resolve(reply.result);
      });
      socket.send(JSON.stringify({id,method,params}));
    });
    const evaluate=async expression=>{
      const reply=await send("Runtime.evaluate",{expression,returnByValue:true});
      assert(!reply.exceptionDetails,"Synthetic browser evaluation failed");
      return reply.result.value;
    };
    const evaluateAsync=async expression=>{
      const reply=await send("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true});
      assert(!reply.exceptionDetails,"Synthetic browser async evaluation failed");
      return reply.result.value;
    };
    const visible=label=>waitFor(()=>evaluate(`document.body?.innerText.includes(${JSON.stringify(label)})`),label);
    const downloadCsv=label=>evaluateAsync(`(async () => { const link=[...document.querySelectorAll('a')].find(a=>a.textContent.trim()===${JSON.stringify(label)});
      if(!link || link.origin!==location.origin) return null; const response=await fetch(link.href);return [response.status,await response.text()]; })()`);
    const go=async(path,label)=>{
      const url=new URL(path,origin);
      assert.equal(url.origin,origin);
      await send("Page.navigate",{url:url.href});
      await visible(label);
    };
    const fill=async(name,value)=>assert(await evaluate(`(() => {
      const field=document.querySelector(${JSON.stringify('[name="'+name+'"]')});
      if(!field)return false;
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field),'value').set.call(field,${JSON.stringify(value)});
      field.dispatchEvent(new Event('input',{bubbles:true}));
      field.dispatchEvent(new Event('change',{bubbles:true}));
      return true;
    })()`),"Expected field "+name);
    const signIn=async(path,address)=>{
      await go(path,"Email address");
      await fill("email",address);
      await fill("password",password);
      assert(await evaluate('(() => {const form=document.querySelector("input[name=password]")?.form; if(!form)return false; form.requestSubmit();return true})()'));
      await waitFor(()=>evaluate('location.pathname !== "/login"'),"Synthetic sign-in");
    };
    const layout=async()=>{
      for(const [width,height] of [[1440,900],[768,1024],[390,844]]) {
        await send("Emulation.setDeviceMetricsOverride",{width,height,deviceScaleFactor:1,mobile:width===390});
        await waitFor(()=>evaluate("document.documentElement.scrollWidth <= innerWidth + 1"),"responsive width");
      }
      const tab={key:"Tab",code:"Tab",windowsVirtualKeyCode:9};
      await send("Input.dispatchKeyEvent",{type:"keyDown",...tab});
      await send("Input.dispatchKeyEvent",{type:"keyUp",...tab});
      assert(await evaluate("document.activeElement !== document.body && document.activeElement.matches(':focus-visible')"),"Expected visible keyboard focus");
    };
    await send("Page.enable");
    await send("Runtime.enable");
    await send("Network.enable");
    await send("Emulation.setEmulatedMedia",{features:[{name:"prefers-reduced-motion",value:"reduce"}]});
    enter("invitation_hydration");
    await go(invitedPath,"Create invited account");
    await waitFor(()=>evaluate('document.querySelector("input[name=token]")?.value.length === 64 && !location.hash'),"Invitation hydration");
    assert(await evaluate('matchMedia("(prefers-reduced-motion: reduce)").matches'));
    enter("invitation_layout_and_focus");
    await layout();
    enter("attendance_admin_authentication");
    await signIn(attendanceSettingsPath,email);
    enter("attendance_settings");
    await go(attendanceSettingsPath,"Save attendance settings");
    enter("attendance_layout_and_focus");
    await layout();
    enter("receipt_issuer_settings");
    await visible("Save receipt issuer");
    assert.equal(await evaluate('document.querySelector("input[name=issuer]")?.value'),"Fixture Gym Ltd");
    enter("member_intake_layout_and_focus");
    await go(memberIntakePath,"Operational contact");
    assert(await evaluate('!!document.querySelector("input[name=contactEmail]")?.labels?.length'));
    assert(await evaluate('!!document.querySelector("input[name=contactPhone]")?.labels?.length'));
    await layout();
    enter("member_archive_confirmation");
    await go(operations.profile,"Archive member");
    assert(await evaluate(`(() => { const item=[...document.querySelectorAll('summary')].find(el=>el.textContent.trim()==='Archive member');
      item?.click();return !!item?.parentElement.querySelector('textarea[name=reason]:required') && item.parentElement.open; })()`));
    enter("membership_access_controls");
    await go(operations.term,"Membership access");
    await visible("Suspend access");
    assert(await evaluate('document.body.innerText.includes("Stored term") && document.body.innerText.includes("Expiry (exclusive)")'));
    enter("membership_transition_and_filter");
    await fill("action","suspend");
    await visible("Suspension blocks new access");
    await fill("reason","Synthetic browser lifecycle verification");
    assert(await evaluate(`(() => {
      const field=document.querySelector('input[name=confirm]');
      if (!field || !field.form) return false;
      field.click();
      field.form.requestSubmit();
      return true;
    })()`));
    await visible("Membership access updated");
    await go(operations.suspendedTerms,"Membership register");
    await visible("Browser lifecycle term");
    assert.equal(await evaluate('document.querySelector("select[name=status]")?.value'),"suspended");
    enter("trainer_profile_fields");
    await go(operations.trainer,"Save trainer profile");
    assert(await evaluate('!!document.querySelector("input[name=specialty]")?.labels?.length && !!document.querySelector("textarea[name=qualifications]")?.labels?.length'));
    enter("booked_class_reschedule_form");
    await go(operations.schedule,"Confirmed bookings stay in place");
    enter("booked_class_reschedule_submit");
    await fill("start",operations.newStart);
    assert(await evaluate(`(() => {const form=document.querySelector('input[name=start]')?.form; if (!form || !form.reportValidity()) return false;
      form.requestSubmit();return true})()`));
    enter("booked_class_reschedule_feedback");
    await visible("Confirmed bookings were kept");
    enter("booked_class_reschedule_persistence");
    await go(operations.schedule,"Confirmed bookings stay in place");
    await waitFor(()=>evaluate(`document.querySelector('input[name=start]')?.value===${JSON.stringify(operations.newStart)}`),"Saved reschedule time");
    enter("attendance_screen_and_csv");
    await go(operations.attendance,"Attendance log");
    await waitFor(()=>evaluate('!!document.querySelector(\'ul[aria-label="Recorded check-ins"]\')'),"Attendance entries");
    await visible(operations.memberNumber);
    const csv=await downloadCsv("Export CSV");
    assert.equal(csv?.[0],200);
    assert(csv[1].includes(operations.memberNumber));
    assert.match(csv[1],/T10:00:00Z/);
    assert.doesNotMatch(csv[1],/DIR-B|Other gym fixture/);
    enter("receipt_correction_and_print");
    await go(operations.receipt,"Partially reversed");
    await visible("14 Synthetic Avenue");
    assert(await evaluate('document.body.innerText.includes("Total corrected") && document.body.innerText.includes("Synthetic private note")'));
    await send("Emulation.setEmulatedMedia",{media:"print",features:[{name:"prefers-reduced-motion",value:"reduce"}]});
    assert(await evaluate('!document.body.innerText.includes("Synthetic private note") && document.body.innerText.includes("14 Synthetic Avenue")'));
    const pdf=await send("Page.printToPDF",{printBackground:true});
    assert.equal(Buffer.from(pdf.data,"base64").subarray(0,5).toString(),"%PDF-");
    enter("report_screen_csv_and_print");
    await send("Emulation.setEmulatedMedia",{media:"screen",features:[{name:"prefers-reduced-motion",value:"reduce"}]});
    await go(operations.reports,"Net recorded collections");
    assert(await evaluate('document.querySelector("[data-print-document]")?.innerText.includes("3.00")'));
    const report=await downloadCsv("Export summary CSV");
    assert.equal(report?.[0],200);
    assert.match(report[1],/net[^\r\n]*USD[^\r\n]*,300(?:\r?\n|$)/);
    await send("Emulation.setEmulatedMedia",{media:"print",features:[{name:"prefers-reduced-motion",value:"reduce"}]});
    assert(await evaluate('document.querySelector("[data-print-document]")?.innerText.includes("3.00")'));
    enter("report_pdf_generation");
    const reportPdf=await send("Page.printToPDF",{printBackground:true});
    assert.equal(Buffer.from(reportPdf.data,"base64").subarray(0,5).toString(),"%PDF-");
    enter("member_attendance_checkout_and_privacy");
    await send("Emulation.setEmulatedMedia",{media:"screen",features:[{name:"prefers-reduced-motion",value:"reduce"}]});
    await send("Network.clearBrowserCookies");
    await signIn(operations.memberAttendance,operations.memberEmail);
    await go(operations.memberAttendance,"Your attendance");
    await waitFor(()=>evaluate(`document.querySelector('ol[aria-label="Your check-ins"] li')?.innerText.includes("35 min")`),"Owned visit duration");
    assert.equal(await evaluate(`document.querySelectorAll('ol[aria-label="Your check-ins"] li').length`),1);
    await layout();
    enter("console");
    if (errors > 0) onBrowserErrors?.(Object.fromEntries(errorCategories));
    assert.equal(errors,0,"Expected no browser console errors");
  } finally {
    socket?.close();
    if (chrome.pid && chrome.exitCode===null&&chrome.signalCode===null) {
      const exited=once(chrome,"exit");
      chrome.kill();
      await Promise.race([exited,delay(5000)]);
    }
    proxy.closeAllConnections();
    await new Promise(resolve=>proxy.close(resolve));
  }
}
