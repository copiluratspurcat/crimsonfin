import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// `npm run dev` proxies to a local gateway by default. To try the UI against a
// remote gateway, set CRIMSONFIN_GATEWAY (e.g. https://device.tailnet.ts.net:8443).
// The gateway only accepts mutations from its own origin, so the dev proxy
// presents that origin; sign in through the dev page as usual.
const gateway = process.env.CRIMSONFIN_GATEWAY || 'http://127.0.0.1:8099';
const proxy = {
  target: gateway, changeOrigin: true, secure: true,
  configure: (server: any) => server.on('proxyReq', (req: any) => {
    if (req.getHeader('origin')) req.setHeader('origin', new URL(gateway).origin);
  })
};

export default defineConfig({
  plugins: [react(), {
    name: 'unrar-csp-safe-names',
    enforce: 'pre',
    transform(code, id) {
      if (!id.replaceAll('\\', '/').includes('node-unrar-js/') || !code.includes('function createNamedFunction(name,body)')) return;
      // Emscripten uses eval only to name this wrapper. A closure preserves its
      // call/constructor semantics without weakening the gateway CSP.
      return code.replace(/function createNamedFunction\(name,body\)\{.*?\}function extendError/s,
        'function createNamedFunction(name,body){ const wrapper = function(...args){ return body.apply(this,args); }; Object.defineProperty(wrapper,"name",{value:makeLegalFunctionName(name)}); return wrapper; }function extendError').replace(/function craftInvokerFunction\(humanName,argTypes,classType,cppInvokerFunc,cppTargetFunc\)\{.*?\}function __embind_register_class_function/s, `function craftInvokerFunction(humanName,argTypes,classType,cppInvokerFunc,cppTargetFunc){
          const method=argTypes[1]!==null&&classType!==null;
          const stacked=argTypes.slice(1).some(t=>t!==null&&t.destructorFunction===undefined);
          return function(...args){
            if(args.length!==argTypes.length-2) throwBindingError('Wrong argument count for '+humanName);
            const destructors=stacked?[]:null, wired=[], types=[];
            if(method){wired.push(argTypes[1].toWireType(destructors,this));types.push(argTypes[1]);}
            args.forEach((v,i)=>{wired.push(argTypes[i+2].toWireType(destructors,v));types.push(argTypes[i+2]);});
            const result=cppInvokerFunc(cppTargetFunc,...wired);
            if(stacked)runDestructors(destructors);else types.forEach((t,i)=>{if(t.destructorFunction!==null)t.destructorFunction(wired[i]);});
            if(argTypes[0].name!=='void')return argTypes[0].fromWireType(result);
          };
        }function __embind_register_class_function`);
    }
  }],
  root: 'web',
  // The player chunk is ~620 kB, almost all hls.js; it loads on demand, so allow it without a warning.
  build: { outDir: '../dist', emptyOutDir: true, sourcemap: false, chunkSizeWarningLimit: 700 },
  server: {
    port: 5173,
    proxy: { '/api': proxy, '/jellyfin': proxy }
  }
});
