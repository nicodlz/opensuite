// The native bridge lives in shell/esuno-app.ts, the single native-shell helper.
export {
  isEsunoApp as inEsunoApp,
  openNative,
  type NativeApp,
} from "../shell/esuno-app.ts";
