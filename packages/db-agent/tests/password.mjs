import {portalWrite,companyLogin,portalData,closePool} from '../dist/index.mjs';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
const db=new URL(process.env.DATABASE_URL);
assert(db.hostname==="localhost"&&db.pathname==="/green_password_test"&&db.searchParams.get("host")?.startsWith("/private/tmp/gsdb."));
const user="wanhua",org="E_WANHUA",pw=randomBytes(8).toString('hex'),newpw=randomBytes(16).toString('hex');
process.env.ENTERPRISE_INITIAL_PASSWORD=pw;
try {
  await portalWrite({user:process.env.AUTH_USERNAME},{op:'account',org,login:user,initialOnly:'yes'});
  const s={user,...await companyLogin(user,pw)};
  assert(s.mustChange);
  await assert.rejects(portalData(s,2025));
  await assert.rejects(portalWrite(s,{op:'profile',org}),/账号已变更/);
  await portalWrite(s,{op:'password',currentPassword:pw,password:newpw,confirmPassword:newpw});
  assert(!await companyLogin(user,pw));
  await assert.rejects(portalData(s,2025));
  const fresh={user,...await companyLogin(user,newpw)};
  assert(fresh.org===org&&!fresh.mustChange);
  assert.equal((await portalData(fresh,2025)).companies.length,1);
  console.log("initial lock, password change, session invalidation and relogin OK");
} finally {await closePool()}
