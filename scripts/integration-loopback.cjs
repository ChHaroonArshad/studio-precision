const net = process.getBuiltinModule("node:net");

// Test-only transport guard, preloaded before npm, the test worker and Next.js.
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function loopbackConnect(...args) {
  const [first, second] = Array.isArray(args[0]) ? args[0] : args;
  const host = typeof first === "object" && first !== null && !first.path
    ? first.host
    : typeof first === "number" && typeof second === "string" ? second : undefined;
  if (host !== "127.0.0.1" && host !== "::1") {
    const error = Object.assign(new Error("Integration TCP connections must use numeric loopback."), { code: "ERR_INTEGRATION_EGRESS" });
    // Next dev probes npm release metadata and treats an offline socket as expected.
    if (host === "registry.npmjs.org" && Number(first.port) === 443) {
      process.stderr.write("STUDIO_INTEGRATION_REGISTRY_BLOCKED\n");
      process.nextTick(() => this.destroy(error));
      return this;
    }
    process.stderr.write("STUDIO_INTEGRATION_EGRESS_DENIED\n");
    throw error;
  }
  return connect.apply(this, args);
};
Object.defineProperty(globalThis, Symbol.for("studio.integration.loopback"), { value: true });
