import assert from "node:assert/strict";
import { chromium } from "playwright-core";
const origin=process.argv[2]||"http://127.0.0.1:3141";
assert.equal(new URL(origin).hostname,"127.0.0.1");
const old="10000000-0000-4000-8000-000000000001",next="10000000-0000-4000-8000-000000000002";
const actor="20000000-0000-4000-8000-000000000001";
const factor=(id,friendly_name,status="verified")=>({id,friendly_name,status,factor_type:"totp",created_at:id===old?"2026-12-01T00:00:00Z":"2027-01-01T00:00:00Z",updated_at:"2027-01-01T00:00:00Z"});
let factors=[factor(old,"Anterior")], challengeIds=[], removals=[],verified=[];
let refreshes=0,dropKeptOnVerify=false;
const user=()=>({id:actor,email:"fixture@example.invalid",role:"authenticated",aud:"authenticated",app_metadata:{},user_metadata:{},created_at:"2026-12-01T00:00:00Z",factors});
const session=(aal)=>({access_token:["{\"alg\":\"HS256\",\"typ\":\"JWT\"}",JSON.stringify({sub:actor,role:"authenticated",aal,exp:Math.floor(Date.now()/1000)+3600,iat:Math.floor(Date.now()/1000),amr:[]}),"mock"].map(x=>Buffer.from(x).toString("base64url")).join("."),refresh_token:"mock",expires_in:3600,token_type:"bearer",user:user()});
const browser=await chromium.launch({executablePath:process.env.PAYMENTS_CHROMIUM,headless:true});
try{
  const page=await browser.newPage();
  page.setDefaultTimeout(15000);
  await page.route("**/*",async route=>{
    const req=route.request(),u=new URL(req.url());
    if(u.origin===origin)return route.continue();
    if(u.origin!=="http://127.0.0.1:54321")return route.abort();
    const respond=(body,status=200)=>route.fulfill({status,json:body,headers:{"access-control-allow-origin":"*"}});
    if(req.method()==="OPTIONS")return route.fulfill({status:204,headers:{"access-control-allow-origin":"*","access-control-allow-methods":"GET,POST,DELETE,OPTIONS","access-control-allow-headers":"*"}});
    const parts=u.pathname.split("/"),last=parts.at(-1);
    if(last==="token"){
      if(u.searchParams.get("grant_type")==="refresh_token"){refreshes++;return respond(session("aal2"));}
      return respond(session("aal1"));
    }
    if(last==="user")return respond(user());
    if(last==="logout")return route.fulfill({status:204,headers:{"access-control-allow-origin":"*"}});
    if(last==="admin_users")return respond([{role:"owner",user_id:actor}]);
    if(last==="factors"&&req.method()==="POST"){
      assert.equal(req.postDataJSON().friendly_name,"Microsoft Authenticator nuevo");
      factors.push(factor(next,req.postDataJSON().friendly_name,"unverified"));
      return respond({id:next,type:"totp",totp:{qr_code:'<svg xmlns="http://www.w3.org/2000/svg" width="50" height="50"><rect width="50" height="50"/></svg>',secret:"FAKE_ONLY_TOTP_SECRET_FOR_TEST"}});
    }
    if(last==="challenge"){
      challengeIds.push(parts.at(-2));return respond({id:"30000000-0000-4000-8000-000000000001",type:"totp",expires_at:Math.floor(Date.now()/1000)+60});
    }
    if(last==="verify"){
      const id=parts.at(-2),correct=id===old?"111111":"222222";
      if(req.postDataJSON().code!==correct)return respond({message:"Invalid code",code:"mfa_verification_failed"},400);
      verified.push(id);factors=factors.map(f=>f.id===id?{...f,status:"verified"}:f);
      if(dropKeptOnVerify&&id===next){dropKeptOnVerify=false;factors=factors.filter(f=>f.id!==next);}
      return respond(session("aal2"));
    }
    if(req.method()==="DELETE"&&parts.at(-2)==="factors"){
      removals.push(last);factors=factors.filter(f=>f.id!==last);return respond({id:last});
    }
    if(last==="payment_summary")return respond({due:0,received:0,pendingCheckCount:0,pendingCheckAmount:0,outstandingCount:0,paidByJob:{},receiptsByMonth:{},workByMonth:{}});
    return respond([]);
  });
  async function password(){
    await page.goto(origin+"/login");
    await page.getByLabel("Correo electrónico").fill("fixture@example.invalid");
    await page.getByLabel("Contraseña",{exact:true}).fill("fake-pass");
    await page.getByRole("button",{name:"Iniciar sesión"}).click();
    await page.getByRole("heading",{name:"Verificación en dos pasos"}).waitFor();
  }
  async function code(c){
    await page.getByLabel("Código de 6 dígitos").fill(c);
    await page.getByRole("button",{name:"Verificar y continuar"}).click();
    await page.getByRole("link",{name:"Seguridad de mi cuenta"}).waitFor();
  }
  await page.goto(origin+"/security");
  await page.getByRole("button",{name:"Iniciar sesión"}).waitFor();
  assert.equal(await page.getByAltText("QR privado del nuevo autenticador").count(),0);
  await password();await code("111111");
  await page.getByRole("link",{name:"Seguridad de mi cuenta"}).click();
  await page.getByText("Anterior",{exact:true}).waitFor();
  assert.equal(await page.getByRole("button",{name:"Retirar autenticador seleccionado"}).count(),0);
  assert.equal(await page.getByLabel("Nombre del nuevo autenticador").inputValue(),"Microsoft Authenticator nuevo");
  await page.getByRole("button",{name:"Agregar autenticador"}).click();
  await page.getByAltText("QR privado del nuevo autenticador").waitFor();
  assert.equal(await page.getByText("FAKE_ONLY_TOTP_SECRET_FOR_TEST").count(),0);
  assert.equal(await page.evaluate(()=>JSON.stringify(localStorage).includes("FAKE_ONLY_TOTP_SECRET_FOR_TEST")),false);
  assert.equal(await page.evaluate(()=>JSON.stringify(sessionStorage).includes("FAKE_ONLY_TOTP_SECRET_FOR_TEST")),false);
  await page.getByLabel("Código del nuevo autenticador").fill("999999");
  await page.getByRole("button",{name:"Verificar nuevo"}).click();
  await page.getByRole("alert").waitFor();
  assert.equal(removals.length,0);
  await page.getByLabel("Código del nuevo autenticador").fill("222222");
  await page.getByRole("button",{name:"Verificar nuevo"}).click();
  await page.getByRole("status").waitFor();
  assert.equal(factors.filter(f=>f.status==="verified").length,2);
  assert.equal(removals.length,0);
  assert.equal(await page.getByAltText("QR privado del nuevo autenticador").count(),0);
  assert.equal(await page.getByRole("button",{name:"Retirar autenticador seleccionado"}).count(),0);
  await page.getByRole("button",{name:"Cerrar sesión"}).click();
  await page.getByRole("button",{name:"Iniciar sesión"}).waitFor();
  await password();
  await page.locator("#mfa-factor").selectOption(next);
  await code("222222");
  assert.equal(verified.at(-1),next);
  assert.equal(challengeIds.at(-1),next);
  await page.getByRole("link",{name:"Seguridad de mi cuenta"}).click();
  await page.locator("select").nth(0).selectOption(old);
  assert.equal(await page.getByRole("button",{name:"Retirar autenticador seleccionado"}).isDisabled(),true);
  await page.getByLabel("Código del autenticador que conservarás").fill("111111");
  await page.getByRole("checkbox").check();
  await page.getByRole("button",{name:"Retirar autenticador seleccionado"}).click();
  await page.getByRole("alert").waitFor();
  assert.equal(removals.length,0);
  // A concurrent change before the final list check must prevent deletion.
  dropKeptOnVerify=true;
  await page.getByLabel("Código del autenticador que conservarás").fill("222222");
  await page.getByRole("checkbox").check();
  await page.getByRole("button",{name:"Retirar autenticador seleccionado"}).click();
  await page.getByRole("alert").waitFor();
  assert.equal(removals.length,0);
  await page.getByRole("button",{name:"Retirar autenticador seleccionado"}).waitFor({state:"detached"});
  assert.equal(dropKeptOnVerify,false);
  assert.equal(factors.length,1);
  // Restore only fictional fixture state, then authenticate again.
  factors.push(factor(next,"Microsoft Authenticator nuevo"));
  await page.getByRole("button",{name:"Cerrar sesión"}).click();
  await page.getByRole("button",{name:"Iniciar sesión"}).waitFor();
  await password();
  await page.locator("#mfa-factor").selectOption(next);
  await code("222222");
  await page.getByRole("link",{name:"Seguridad de mi cuenta"}).click();
  await page.locator("select").nth(0).selectOption(old);

  // An expired SDK session is refreshed on reload. The in-memory login proof
  // is intentionally lost, so the older factor cannot be removed on reload.
  await page.evaluate(()=>{
    const key=Object.keys(localStorage).find(k=>k.startsWith("sb-")&&k.endsWith("-auth-token"));
    if(!key)throw Error("Missing fictional session");
    const value=JSON.parse(localStorage.getItem(key));
    value.expires_at=Math.floor(Date.now()/1000)-60;
    localStorage.setItem(key,JSON.stringify(value));
  });
  await page.reload();
  await page.getByText("Microsoft Authenticator nuevo",{exact:true}).waitFor();
  assert.ok(refreshes>0);
  assert.equal(await page.getByRole("button",{name:"Retirar autenticador seleccionado"}).count(),0);
  await page.getByRole("button",{name:"Cerrar sesión"}).click();
  await page.getByRole("button",{name:"Iniciar sesión"}).waitFor();
  await password();await page.locator("#mfa-factor").selectOption(next);await code("222222");
  await page.getByRole("link",{name:"Seguridad de mi cuenta"}).click();
  await page.locator("select").nth(0).selectOption(old);
  await page.getByLabel("Código del autenticador que conservarás").fill("222222");
  await page.getByRole("checkbox").check();
  await page.getByRole("button",{name:"Retirar autenticador seleccionado"}).click();
  await page.getByRole("button",{name:"Iniciar sesión"}).waitFor();
  assert.deepEqual(removals,[old]);assert.equal(factors.length,1);
  await password();await code("222222");
  await page.getByRole("link",{name:"Seguridad de mi cuenta"}).click();
  await page.getByText("Microsoft Authenticator nuevo",{exact:true}).waitFor();
  assert.equal(await page.getByRole("button",{name:"Retirar autenticador seleccionado"}).count(),0);
  console.log("PASS: unauthenticated redirect, one verified factor, private QR, rejected code, enroll and verify new, retirement blocked until actual new-factor login, confirm and challenge retained factor, stale factor removal blocked, refresh loses retirement proof, remove older only, fresh login and no sole-factor retirement.");
}finally{await browser.close();}
