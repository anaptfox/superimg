import {it,expect} from "vitest";
import {video} from "@superimg/types";
import {Frame} from "@superimg/stdlib/tree";
import {changedRanges,planOutputs} from "./outputs.js";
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
