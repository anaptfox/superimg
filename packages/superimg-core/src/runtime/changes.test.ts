import {it,expect} from "vitest";
import {image,video} from "@superimg/types";
import {Frame} from "@superimg/stdlib/tree";
import {changedRanges,planOutputs,type OutputPlan} from "./outputs.js";
const size={width:320,height:180};
const make=(offset=0)=>planOutputs(video({size,fps:10,duration:"8f",render:ctx=>Frame({...size,x:ctx.timeline.frame+offset})}));
it("reports disjoint changes around gaps and compares mapped clocks",()=>{
 const before=make(),after=make(1);
 const report=changedRanges(before,after,{mapFrame:f=>f===3?-1:f}).renditions[0]!;
 expect(report.ranges).toEqual([{from:0,until:3},{from:4,until:8}]);
 expect(report.observed).toBe(7);
 expect(report.gaps[0]?.frame).toBe(3);
 const aligned=changedRanges(before,after,{mapFrame:f=>f-1}).renditions[0]!;
 expect(aligned.observed).toBe(7);
 expect(aligned.ranges).toEqual([]);
});

it("uses the decimal-tolerant frame clock for fractional durations",()=>{
 const makeTimed=(duration:number,changedAt?:number)=>planOutputs(video({
  size,fps:30,duration,
  render:ctx=>Frame({...size,x:changedAt===ctx.timeline.frame?1:0}),
 }));
 const short=changedRanges(makeTimed(4.1),makeTimed(4.1,122)).renditions[0]!;
 expect(short.planned).toBe(123);
 expect(short.observed).toBe(123);
 expect(short.gaps).toEqual([]);
 expect(short.ranges).toEqual([{from:122,until:123}]);

 const long=changedRanges(makeTimed(19.61),makeTimed(19.61,0)).renditions[0]!;
 expect(long.planned).toBe(589);
 expect(long.observed).toBe(589);
 expect(long.gaps).toEqual([]);
 expect(long.ranges).toEqual([{from:0,until:1}]);
});

it("keeps stills, mismatched clocks, failed frames, duplicates and missing variants explicit",()=>{
 const still=planOutputs(image({size,render:()=>Frame(size)}));
 expect(changedRanges(still,still).renditions[0]?.gaps).toEqual([{reason:"unsupported clock"}]);

 const atStill=planOutputs(video({size,fps:30,duration:1,render:()=>Frame(size)}),{format:"png",at:"0.5s"});
 expect(changedRanges(atStill,atStill).renditions[0]?.gaps).toEqual([{reason:"unsupported clock"}]);

 const fpsA=planOutputs(video({size,fps:24,duration:1,render:()=>Frame(size)}));
 const fpsB=planOutputs(video({size,fps:30,duration:1,render:()=>Frame(size)}));
 expect(changedRanges(fpsA,fpsB).renditions[0]?.gaps).toEqual([{reason:"clock or size mismatch"}]);

 const wide=planOutputs(video({size:{width:640,height:360},fps:10,duration:"4f",render:()=>Frame(size)}));
 const narrow=planOutputs(video({size,fps:10,duration:"4f",render:()=>Frame(size)}));
 expect(changedRanges(wide,narrow).renditions[0]?.gaps).toEqual([{reason:"clock or size mismatch"}]);

 const failing=planOutputs(video({size,fps:10,duration:"5f",render:ctx=>{
  if(ctx.timeline.frame===2) throw new Error("boom");
  return Frame({...size,x:ctx.timeline.frame});
 }}));
 const clean=planOutputs(video({size,fps:10,duration:"5f",render:ctx=>Frame({...size,x:ctx.timeline.frame+1})}));
 const failed=changedRanges(clean,failing).renditions[0]!;
 expect(failed.planned).toBe(5);
 expect(failed.observed).toBe(4);
 expect(failed.ranges).toEqual([{from:0,until:2},{from:3,until:5}]);
 expect(failed.gaps).toEqual([{frame:2,reason:"boom"}]);

 const multiA=planOutputs(video({size,fps:10,duration:"2f",variants:{a:{},b:{}},render:()=>Frame(size)}),{variants:["a","b"]});
 const multiB=planOutputs(video({size,fps:10,duration:"2f",variants:{a:{}},render:()=>Frame(size)}),{variants:["a"]});
 const missing=changedRanges(multiA,multiB).renditions;
 expect(missing.find(r=>r.key==='["default","b","root"]')?.gaps).toEqual([{reason:"missing rendition"}]);

 const dup={...clean,targets:[clean.targets[0]!,clean.targets[0]!]} as OutputPlan;
 expect(()=>changedRanges(dup,clean)).toThrow("Duplicate rendition");
});
