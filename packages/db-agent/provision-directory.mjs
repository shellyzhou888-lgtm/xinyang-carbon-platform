/** Provision only active directory members. Never rotate existing credentials on rerun. */
import { randomBytes } from "node:crypto";
import { mkdirSync, realpathSync, openSync, closeSync, writeSync, fsyncSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { homedir } from "node:os";
import { portalWrite, companyLogin, portalData, closePool, loadConfig } from "./dist/index.mjs";
import pg from "pg";
import assert from "node:assert/strict";

const trial = process.argv.includes("--trial");
const user=process.env.AUTH_USERNAME;
assert(user && process.argv.includes("--apply"),"必须设置当前园区管理员环境并明确 --apply");
const url=loadConfig({requireModelKey:false}).databaseUrl;
const connection=new pg.Client({connectionString:url});
try{
 await connection.connect();
 await connection.query("begin read only");
 await connection.query("set local role green_app");
 const db=(await connection.query("select current_database() as name")).rows[0].name;
 assert.equal(db,trial?"green_trial69":"greensystem");
 const eligible=(await connection.query(`select d.entry_id,d.name,m.code,m.node_id
 from core.enterprise_directory d left join portal.members m on m.entry_id=d.entry_id and m.is_active
 where d.entry_type='企业' or (d.entry_type='品牌基地' and d.node_id is not null)
 order by d.entry_id`)).rows;
 assert(eligible.length>0&&eligible.every(r=>r.code));
 const existing=(await connection.query("select login,org from portal.account")).rows;
 await connection.query("commit");
 const folder=join(homedir(),".config","xinyang-carbon","credentials",trial?"trial":"production");
 mkdirSync(folder,{recursive:true,mode:0o700});
 assert.equal(realpathSync(folder),resolve(folder));
 assert.equal(statSync(folder).mode&0o077,0,"凭据目录权限须为 0700");
 let created=0;
 for(const row of eligible){
   if(existing.some(e=>e.org===row.code))continue;
   const login=row.entry_id.toLowerCase();
   assert(/^[a-z0-9_]{3,60}$/.test(login)&&login!==user&&!existing.some(e=>e.login===login));
   const initial=!trial && Boolean(process.env.ENTERPRISE_INITIAL_PASSWORD);
   const password=initial?process.env.ENTERPRISE_INITIAL_PASSWORD:randomBytes(18).toString("base64url");
   const fd=openSync(join(folder,login+".txt"),"wx",0o600);
   try{
     writeSync(fd,[trial?"本机演练库":"正式库",row.name,login,initial?"请向园区领取初始密码":password,"登录后在 设置 → 修改登录密码 中改密。"].join("\n")+"\n");
     fsyncSync(fd);
   }finally{closeSync(fd)}
   await portalWrite({user},{op:"account",org:row.code,login,password:initial?"":password,createOnly:"yes"});
   const binding=await companyLogin(login,password);
   assert.equal(binding?.org,row.code);
   if(initial){assert(binding.mustChange);created++;continue;}
   const own=await portalData({user:login,...binding},2025);
   assert(own.companies.length===1&&own.companies[0].code===row.code&&own.rows.every(r=>r.org===row.code));
   created++;
 }
 console.log({database:db,eligible:eligible.length,created,retained:eligible.length-created,linked:eligible.filter(r=>r.node_id).length});
}finally{await connection.end();await closePool()}
