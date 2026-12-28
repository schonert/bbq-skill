// A simulated client with the official SDK's bridge. No connection to a vendor.
import { AppBridge, PostMessageTransport } from "@modelcontextprotocol/ext-apps/app-bridge"

window.mount = async (view, result, profile) => {
  const frame = document.createElement("iframe")
  frame.setAttribute("sandbox", "allow-scripts")
  frame.style.cssText = "position:fixed;inset:0;width:100%;height:100%;border:0"
  document.body.replaceChildren(frame)
  const trace = window.trace = { calls: [], messages: [], proxyCalls: 0, violations: [] }
  const options = {serverTools:{}}
  if (profile !== "no-message") options.message = { text:{} }
  const bridge = new AppBridge(null, {name:"BBQ laboratory",version:"1.0.0"}, options, {
    hostContext:{theme:"light",locale:"en-US",displayMode:"fullscreen"}
  })
  bridge.oncalltool = async params => {
    trace.proxyCalls++
    return window.toServer(params)
  }
  if (options.message) bridge.onmessage = async ({content}) => {
    trace.messages.push(content.map(b=>b.text).join("\n"))
    return profile === "declined" ? {isError:true} : {}
  }
  const ready = Promise.withResolvers()
  bridge.oninitialized = async () => {
    try {
      trace.capabilities = bridge.getAppCapabilities()
      await bridge.sendToolInput({arguments:{}})
      await bridge.sendToolResult(result)
      // No app-tool discovery is a host behavior, not a handshake flag.
      if (profile !== "no-tools") {
        const { tools } = await bridge.listTools({})
        window.runTool = async (name,args) => {
          if (!tools.some(t=>t.name===name)) throw new Error("Missing tool "+name)
          trace.calls.push(name)
          return bridge.callTool({name,arguments:args},{timeout:3000})
        }
      } else window.runTool = undefined
      ready.resolve()
    } catch (e) { ready.reject(e) }
  }
  const source = frame.contentWindow
  addEventListener("message",e=>{
    if(e.source===source && e.data?.violation) trace.violations.push(e.data.violation)
  })
  await bridge.connect(new PostMessageTransport(source,source))
  frame.srcdoc = view
  return Promise.race([ready.promise,new Promise((_,reject)=>setTimeout(()=>reject(new Error("No handshake")),5000))])
}
