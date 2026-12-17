import { describe, expect, it } from "vitest";
import { createPixelTools, palette, pixelPen } from "./pixel-tools.js";

function board(width = 5, height = 5) {
  const data = new Uint8Array(width * height);
  return {data, ...createPixelTools({width, height, data})};
}

describe("pixel pen", () => {
  it("works directly on a subarray, clips translated shapes, and preserves surrounding bytes", () => {
    const dest = new Uint8Array(11).fill(7);
    const {rect, line, dot} = pixelPen(dest.subarray(1,10),3,3,1,1);
    rect(-1e9,-1e9,2e9,2e9,0);
    line(1e9,0,-1e9,0,1);
    line(0,-1e9,0,1e9,2);
    dot(-1.2,-1.2,3);
    expect([...dest]).toEqual([7,3,2,0,1,2,1,0,2,0,7]);
  });

  it("fills an ellipse, including degenerate axes, then overwrites a clipped polygon", () => {
    const {draw, data} = board();
    draw.oval(2,2,2,1,1);
    draw.oval(2,4,1,0,2);
    draw.poly(3,-1,0,1,0,1,2,-1,2);
    draw.polygon([{x:4,y:3},{x:6,y:3},{x:4,y:6}],4);
    expect([...data]).toEqual([
      3,3,0,0,0,
      3,3,1,0,0,
      1,1,1,1,1,
      0,0,1,0,4,
      0,2,2,2,4,
    ]);
  });

  it("supports transparent stamps, rotation about a source cell and clipped sprite IDs", () => {
    const {draw, data, regions} = board();
    const stamp = {width:3,height:2,data:new Uint8Array([1,2,0,3,4,5])};
    draw.rect(0,0,5,5,8);
    draw.sprite(stamp,{id:"fish",x:2,y:2,originX:1,rotation:Math.PI/2,transparent:0,clip:{x:0,y:2,width:5,height:3}});
    expect([...data.slice(10,20)]).toEqual([8,4,2,8,8,8,5,8,8,8]);
    expect(regions).toEqual([{id:"fish",x:1,y:2,width:2,height:2}]);
    draw.sprite(stamp,{x:0,y:0,warpY:x=>x});
    expect([data[0],data[6],data[17]]).toEqual([1,2,5]);
  });

  it("scales an unanchored stamp edge to edge and safely stamps an overlapping source", () => {
    const {draw, data} = board(4,2);
    draw.sprite({width:2,height:1,data:new Uint8Array([2,3])},{x:0,y:0,scale:2});
    expect([...data]).toEqual([2,2,3,3,2,2,3,3]);
    draw.sprite({width:4,height:2,data},{x:1,y:0});
    expect([...data]).toEqual([2,2,2,3,2,2,2,3]);
  });

  it("keeps text metrics consistent with pixels and falls back to a question mark", () => {
    const {draw,data} = board(18,14);
    expect(draw.measureText("i!",{scale:2})).toBe(18);
    draw.text(9,0,"i!",3,{align:"center",scale:2});
    const other = board(18,14);
    other.draw.text(18,0,"I?",3,{align:"right",scale:2});
    expect(data).toEqual(other.data);
    expect(data[0]).toBe(3);
    expect(data[17 + 2*18]).toBe(3);
    expect(draw.measureText("")).toBe(0);
  });

  it("rejects invalid input before narrowing numeric indices to bytes", () => {
    const {draw} = board();
    expect(()=>draw.dot(1,1,256)).toThrow(/index/);
    expect(()=>draw.line(0,Infinity,0,0,4)).toThrow(/finite/);
    expect(()=>draw.poly(1,1,1,2,2,3)).toThrow(/pairs/);
    expect(()=>draw.anchor(" ",0,0)).toThrow(/unique/);
    draw.pixel(1,0,2,{id:"eye"});
    expect(()=>draw.anchor("eye",0,1)).toThrow(/unique/);
    expect(()=>draw.text(0,0,"A",1,{scale:1.5})).toThrow(/integer/);
    expect(()=>draw.sprite({data:new Uint8Array(1),width:2,height:1},{x:1,y:2})).toThrow(/byte/);
  });
});

describe("indexed camera", () => {
  it("tracks a moving anchor with nearest sampling, projects bounds and accepts HUD drawing afterwards", () => {
    const {draw,camera,data,regions} = board();
    draw.pixel(1,2,8,{id:"glint"});
    draw.anchor("off",4,0);
    camera.track("glint",{zoom:[1,4],progress:.5});
    expect(camera.transform).toEqual({x:1,y:2,zoom:2});
    expect(regions).toEqual([{id:"glint",x:1,y:1,width:2,height:2}]);
    expect([...data.keys()].filter(i=>data[i]===8)).toEqual([6,7,11,12]);
    draw.pixel(0,0,4,{id:"hud"});
    expect(regions[1]).toEqual({id:"hud",x:0,y:0,width:1,height:1});
    expect(data[0]).toBe(4);
  });

  it("uses original cell coordinates for sample effects, fills exposed edges and composes transforms", () => {
    const {draw,camera,data} = board(4,2);
    draw.rect(0,0,4,2,1);
    camera.focus({x:0,y:1},{zoom:1,follow:.5,fill:9,sample:(index,x,y)=>index+x+y});
    expect([...data]).toEqual([9,1,2,3,9,2,3,4]);
    camera.focus({x:3,y:1},{zoom:2});
    expect(camera.transform).toEqual({x:2,y:1,zoom:2});
    expect(()=>camera.focus("missing",{zoom:1})).toThrow(/target/);
    expect(()=>camera.focus({x:0,y:0},{zoom:0})).toThrow(/zoom/);
  });
});

describe("named pixel palettes", () => {
  it("owns themes, interpolates straight alpha, clamps ends and supports a hard cut", () => {
    const noon = new Uint8Array([0,0,0,0,255,255,255,255]);
    const themes = palette({noon,night:["#fff","#000"]},{lamp:1});
    noon.fill(3);
    themes.at("noon").fill(5);
    expect(themes.color("lamp")).toBe(1);
    expect(themes.names).toEqual({ lamp: 1 });
    const keys = [{at:3,value:"noon"},{at:7,value:"night",ease:"smooth"},{at:9,value:"noon",ease:"step"}] as const;
    expect(themes.track(0,keys)).toEqual(themes.at("noon"));
    expect([...themes.track(4,keys)]).toEqual([40,40,40,40,215,215,215,255]);
    expect(themes.track(5,keys)).toEqual(themes.mix("noon","night",.5));
    expect(themes.track(8,keys)).toEqual(themes.at("night"));
    expect(themes.track(9,keys)).toEqual(themes.at("noon"));
    expect(themes.track(12,keys)).toEqual(themes.at("noon"));
  });

  it("rejects incompatible themes, unknown names and ambiguous track times", () => {
    expect(()=>palette({a:["#000"],b:["#000","#fff"]})).toThrow(/same/);
    expect(()=>palette({a:["#000"]},{lamp:1})).toThrow(/index/);
    const themes = palette({a:["#fff"]});
    expect(()=>themes.color("constructor")).toThrow(/Unknown/);
    expect(()=>themes.track(1,[{at:0,value:"a"},{at:0,value:"a"}])).toThrow(/increasing/);
  });
});
