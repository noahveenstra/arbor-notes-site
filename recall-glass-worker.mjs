import { drawGlass } from "./liquid-glass-renderer.mjs?v=arb-316";
import { paintBackground } from "./glass-scene.mjs?v=arb-316";

const scene=new OffscreenCanvas(1,1);
const output=new OffscreenCanvas(1,1);
self.onmessage=({data})=>{
  const {generation,background,imageWidth,imageHeight,geometry,material,interaction}=data;
  try {
    if(paintBackground(scene,background,imageWidth,imageHeight)) {
      const result=drawGlass(output,scene,{x:0,y:0,width:imageWidth,height:imageHeight},geometry,material,interaction);
      if(result) {
        const bitmap=output.transferToImageBitmap();
        self.postMessage({generation,result,bitmap},[bitmap]);
        return;
      }
    }
  } catch {
    // Some browsers expose OffscreenCanvas without WebGL2 in a worker.
  }
  self.postMessage({generation});
};
