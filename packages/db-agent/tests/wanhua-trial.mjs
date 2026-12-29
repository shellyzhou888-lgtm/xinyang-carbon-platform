import {portalData,portalWrite,companyLogin,closePool} from "../dist/index.mjs";
import {readFileSync} from "node:fs";
import {homedir} from "node:os";
import assert from "node:assert/strict";

const db=new URL(process.env.DATABASE_URL);
assert(db.hostname==="localhost"&&db.pathname==="/green_trial69"&&db.searchParams.get('host')?.startsWith("/private/tmp/gsdb."));
const org="E_WANHUA",park={user:process.env.AUTH_USERNAME},month="2025-11",ref="WH-TEST-01";
const [, ,user,password]=readFileSync(homedir()+"/.config/xinyang-carbon/credentials/trial/wanhua.txt","utf8").split("\n");
const binding=await companyLogin(user,password);
assert.equal(binding.org,org);
const firm={user,...binding};
const save=(who,op,f)=>portalWrite(who,{org,op,...f});
const current=async kind=>(await portalData(firm,2025)).entries.find(d=>d.kind===kind&&d.is_current);
try {
 await save(firm,"meter",{ref,carrier:"ELEC_GRID",location:"演练车间",title:"演练电表",multiplier:"1"});
 await save(firm,"source",{title:"演练外购电力",boundary:"演练车间",carrier:"ELEC_GRID"});
 for(const title of ["填报","核算"])await save(park,"task",{month,title,note:"仅限演练"});
 await save(firm,"reading",{ref,month,quantity:"1000"});
 const id=(await current("读数")).id;
 await assert.rejects(()=>save(firm,"approve",{id}));
 await save(park,"reject",{id,note:"演练复核"});
 await save(firm,"reading",{ref,month,quantity:"1200",note:"演练更正"});
 await save(park,"approve",{id:(await current("读数")).id});
 assert.equal((await current("填报")).state,"已审核");
 await save(firm,"calculate",{id:(await current("核算")).id});
 const submitted=await current("核算");
 assert(+submitted.body.s2>0);
 await save(park,"approve",{id:submitted.id});
 assert.equal((await current("核算")).state,"已审核");
 await save(firm,"report",{year:"2025",title:"综合"});
 for(const title of ["填报","核算"])await save(park,"task",{month:"2025-12",title,note:"待用户自行试填"});
 console.log("演练通过",org,month,submitted.body.s2,"tCO2");
}finally{await closePool()}
