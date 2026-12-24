// In development react-lang mounts a widget that runs a script from cdn.jsdelivr.net; claiming its flag first keeps remote code out of signed-in pages.
Object.assign(globalThis, { [Symbol.for("openui.devtools.autoMount")]: true });

export {};
