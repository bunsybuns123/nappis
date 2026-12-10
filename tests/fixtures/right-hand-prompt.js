// White glyph pixels from the supplied Space caption; no screenshot background.
import {inflateSync} from "node:zlib";
const glyphs=inflateSync(Buffer.from("eJztllmOwzAMQ+P7X3pQNIsokd6CNAZG/Mm0lijp2U5n21KpVCqVSqVSqVSKqJRyJ3c+eS99WOzP70MZQ0bTeiij4jGXm2RU7mJkAEhXxvqC7ieR39ypRZVklNYjY29k9D2vPVQv5u92VGzbvFv8d/CeiRk4PEaVQz5zEtfVUSEmny/sAoZZMjrKVRIlu8g4Y6zLyIixpsiEaWAhfnJRmzabIgNboOs8ScZ1b8jAM8zWjvJe/JXCyLifdF9G1vel59CE9vkqDSMDdJjxo9RH5kyhdRWZuX9orqTWDSghzHfYZ8aDFJn9CS0EpwqZ+etkTDvIYJgio83KMSZESTJwWGbI8EZGyJhZamRcmCCjzLbDwzX9HBnVyCAZRCHJkCxChpkBGR/EyRwpOHcvGdnIGBkDgJOJYZoMNfuu+GbbZMJ8oi4j48YYEXiEc1ewpgurkyGH2Bxs51whI1Pi5OLM3L1NxXYBo5zfk4+iIWYGZPreM8jX+zIycXNCjXAZa2TOvYlkwrZdYYKMMiMjX0E9ZK5JEUiLjEcxRMbdF1j1vYUBaIe0tLUKd69NhhpAIV+Z1RgkM7P6E73VQkkyqurqZF7qoAXmbTLNnXu0civgR62I6u8f2jWVYFKpVCr1v/UHVd8Gtg==","base64"));
export function paintRightHandPrompt(f,{visible=()=>true,scale=1,dx=0,dy=0,mirrored=false}={}) {
  f.gameCanvas.width=940*scale;f.gameCanvas.height=550*scale;
  f.gameCanvas.getContext=()=>({getImageData(x,y,width,height){
    const data=new Uint8ClampedArray(width*height*4);
    for(let row=0;row<height;row++)for(let col=0;col<width;col++) {
      const px=Math.floor((x+col)/scale)-110-dx,py=Math.floor((y+row)/scale)-215-dy;
      const white=visible()&&px>=0&&px<282&&py>=0&&py<43&&glyphs[py*282+(mirrored?281-px:px)];
      data.set(white?[255,255,255,255]:[60,60,60,255],(row*width+col)*4);
    }
    return {data,width,height};
  }});
}
