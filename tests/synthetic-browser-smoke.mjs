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

export function waitForHydratedField(send, selector) {
  return waitFor(async()=>{
    const expression=`document.querySelector(${JSON.stringify(selector)})`;
    const {result}=await send("Runtime.evaluate",{expression,objectGroup:"studio-hydration"});
    if (!result?.objectId) return false;
    try {
      // React attaches the native validation listener to form controls as they hydrate.
      const {listeners}=await send("DOMDebugger.getEventListeners",{objectId:result.objectId,depth:1});
      return listeners.some(listener=>listener.type==="invalid");
    } finally {
      await send("Runtime.releaseObjectGroup",{objectGroup:"studio-hydration"});
    }
  },"Hydrated form control");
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
  onStage("browser_launch");
  const chrome = spawn(executable,["--headless=new","--no-first-run","--disable-extensions","--disable-background-networking",
    "--disable-component-update","--disable-quic","--remote-debugging-port=0","--remote-debugging-address=127.0.0.1",
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
    "--proxy-server=http://127.0.0.1:"+proxy.address().port,"--user-data-dir="+profile,"about:blank"],{
    windowsHide:true,stdio:"ignore",
  });
  let launchFailed=false;
  chrome.once("error",()=>{launchFailed=true;});
  let socket;
  const errorCategories=new Map();
  try {
    const port = await waitFor(async()=>{
      if (launchFailed || chrome.exitCode!==null || chrome.signalCode!==null) throw new Error("Chromium exited before exposing DevTools");
      const file=await readFile(join(profile,"DevToolsActivePort"),"utf8").catch(()=>null);
      const value=file?.split(/\r?\n/)[0];
      return value && /^[0-9]{1,5}$/.test(value) ? value : null;
    },"browser launch");
    onStage("browser_target_discovery");
    const target = await waitFor(async()=>{
      const response = await fetch("http://127.0.0.1:"+port+"/json/list",{signal:AbortSignal.timeout(2000)}).catch(()=>null);
      if (!response?.ok) return null;
      const targets = await response.json().catch(()=>null);
      return Array.isArray(targets) ? targets.find(entry=>entry.type==="page" && entry.webSocketDebuggerUrl) : null;
    },"browser page target");
    const endpoint = new URL(target.webSocketDebuggerUrl);
    assert.equal(endpoint.origin,"ws://127.0.0.1:"+port);
    onStage("browser_connection");
    socket = new WebSocket(endpoint);
    await waitFor(()=>socket.readyState===WebSocket.OPEN,"browser connection");
    const pending = new Map();
    let next=0, errors=0, browserStage="startup";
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
        const category=/hydrated but some attributes/i.test(description) ? "hydration_attributes"
          : /hydrat|react error #(?:418|423|425)/i.test(description) ? "hydration"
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
    const hydratedField=selector=>waitForHydratedField(send,selector);
    const fill=async(name,value,scope="")=>{
      const selector=(scope+' [name="'+name+'"]').trim();
      await hydratedField(selector);
      assert(await evaluate(`(() => {
        const field=document.querySelector(${JSON.stringify(selector)});
        if(!field)return false;
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field),'value').set.call(field,${JSON.stringify(value)});
        field.dispatchEvent(new Event('input',{bubbles:true}));
        field.dispatchEvent(new Event('change',{bubbles:true}));
        return true;
      })()`),"Expected field "+name);
    };
    const click=async(selector)=>assert(await evaluate(`(() => {
      const target=document.querySelector(${JSON.stringify(selector)});
      if (!(target instanceof HTMLElement) || target.matches(":disabled")) return false;
      target.click();return true;
    })()`),"Expected interactive browser control");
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
    enter("browser_protocol_setup");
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
    await waitFor(()=>evaluate('document.querySelector("#primary-trainer-panel button[type=submit]")?.getAttribute("tabindex") === "0"'),
      "Stable Trainer assignment button tab stop with reduced motion");
    // Activating native <details> before React hydrates changes the server DOM's open attribute.
    await hydratedField('details textarea[name="reason"]:required');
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
    await click('a[href^="'+operations.term+'?"]');
    await visible("Synthetic browser lifecycle verification");
    assert.equal(await evaluate('new URLSearchParams(location.search).get("status")'),"suspended");
    await click('a[href^="'+operations.suspendedTerms.split("?")[0]+'?"]');
    await visible("Membership register");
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
    await send("Emulation.setEmulatedMedia",{media:"screen",features:[{name:"prefers-reduced-motion",value:"reduce"}]});
    enter("admin_attendance_private_lookup_checkin_checkout_correction");
    await go(operations.attendanceDesk,"Find by phone");
    await hydratedField('input[name="contactSearch"]');
    await click("#private-member-search");
    await fill("contactSearch","50142");
    await click('form:has(input[name="contactSearch"]) button[type="submit"]');
    await visible("1 matches on this page");
    assert(!await evaluate('location.href.includes("50142")'),"Private search never appears in the URL");
    await click('a[href*="member='+operations.checkInMemberId+'"]');
    const checkIn='form:has(input[name="memberId"][value="'+operations.checkInMemberId+'"]) button[type="submit"]';
    await waitFor(()=>evaluate(`!!document.querySelector(${JSON.stringify(checkIn)})`),"Selected check-in");
    await click(checkIn);
    await visible("Check-in recorded.");
    await click('button[name="visit"][value*="'+operations.checkInMemberId+'"]');
    await visible("Checkout recorded.");
    await go(operations.attendanceDesk+"?q="+operations.checkInNumber,"Correct visit times");
    await hydratedField('input[name="checkIn"]');
    await click('details:has(input[name="checkIn"]) > summary');
    const checkout=await evaluate('document.querySelector(\'input[name="checkOut"]\')?.value');
    assert(Number.isFinite(Date.parse(checkout)),"Checkout timestamp persisted");
    await fill("checkOut",new Date(Date.parse(checkout)+1000).toISOString());
    await fill("reason","Synthetic browser correction");
    await click('form:has(input[name="checkIn"]) button[type="submit"]');
    await visible("Correction saved with its reason and original timestamps.");
    await click('a[href*="correctionMember='+operations.checkInMemberId+'"]');
    await visible("Synthetic browser correction");
    enter("member_attendance_checkout_and_privacy");
    await send("Network.clearBrowserCookies");
    await signIn(operations.memberAttendance,operations.memberEmail);
    await go(operations.memberAttendance,"Your attendance");
    await waitFor(()=>evaluate(`document.querySelector('ol[aria-label="Your check-ins"] li')?.innerText.includes("35 min")`),"Owned visit duration");
    assert.equal(await evaluate(`document.querySelectorAll('ol[aria-label="Your check-ins"] li').length`),1);
    await layout();
    enter("trainer_roster_filters_and_member_navigation");
    await send("Network.clearBrowserCookies");
    await signIn(operations.trainerRoster,operations.trainerEmail);
    await go(operations.trainerRoster,"Assigned members");
    await waitFor(()=>evaluate('!!document.querySelector(\'form[role="search"] input[name="q"]\')'),"Trainer roster search");
    await fill("q",operations.memberNumber,'form[role="search"]');
    await click('form[role="search"] button[type="submit"]');
    await waitFor(()=>evaluate(`new URLSearchParams(location.search).get("q")===${JSON.stringify(operations.memberNumber)}`),"Trainer roster filter");
    await waitFor(()=>evaluate(`!!document.querySelector(${JSON.stringify('a[href="'+operations.trainerMember+'"]')})`),"Authorized trainer member");
    await click('a[href="'+operations.trainerMember+'"]');
    await visible("Training assignment");
    assert.equal(await evaluate("location.pathname"),operations.trainerMember);
    enter("trainer_availability_changes");
    await go(operations.trainerAvailability,"Save availability");
    const start=operations.availabilityDay;
    const add='form:has(button[name="intent"][value="save"]):not(:has(button[value="cancel"]))';
    await fill("start",start+"T12:00",add);
    await fill("end",start+"T15:00",add);
    await click(add+' button[name="intent"][value="save"]');
    await visible("Availability saved.");
    await go(operations.trainerAvailability,"Edit availability");
    const edit='form:has(button[name="intent"][value="cancel"])';
    await hydratedField(edit+' input[name="start"]');
    await click('details:has(button[name="intent"][value="cancel"]) > summary');
    assert.equal(await evaluate(`document.querySelector(${JSON.stringify(edit+' input[name="start"]')})?.value`),start+"T12:00");
    await click(edit+" details > summary");
    assert(await evaluate(`!!document.querySelector(${JSON.stringify(edit+' select[name="startOccurrence"] option[value="later"]')})`));
    await fill("start",start+"T13:00",edit);
    await click(edit+' button[name="intent"][value="save"]');
    await visible("Keep the window that covers an existing session");
    await fill("start",start+"T12:00",edit);
    await fill("end",start+"T16:00",edit);
    await click(edit+' button[name="intent"][value="save"]');
    await visible("Availability saved.");
    await go(operations.trainerAvailability,"Edit availability");
    await hydratedField(edit+' input[name="start"]');
    await click('details:has(button[name="intent"][value="cancel"]) > summary');
    assert.equal(await evaluate(`document.querySelector(${JSON.stringify(edit+' input[name="end"]')})?.value`),start+"T16:00");
    await click(edit+' button[name="intent"][value="cancel"]');
    await waitFor(()=>evaluate(`!document.querySelector(${JSON.stringify(edit)})`),"Cancelled window removed from upcoming");
    await go(operations.trainerAvailability+"?history=1","Cancelled");
    enter("console");
    assert.equal(errors,0,"Expected no browser console errors");
  } finally {
    if (errorCategories.size) onBrowserErrors?.(Object.fromEntries(errorCategories));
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
