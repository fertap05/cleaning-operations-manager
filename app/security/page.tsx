"use client";

import {useCallback,useEffect,useRef,useState} from "react";
import type {FormEvent} from "react";
import {supabase} from "@/lib/supabase";
import {useAuth} from "@/components/AuthProvider";

type Factor={id:string;name:string;createdAt:string};
type Enrollment={id:string;qr:string};
const newName="Microsoft Authenticator nuevo";

// Store only the display metadata; never retain the TOTP secret or enrollment URI.
async function listVerified():Promise<Factor[]>{
  const {data,error}=await supabase.auth.mfa.listFactors();
  if(error||!data)throw new Error("No se pudieron consultar los autenticadores.");
  return data.totp.filter(f=>f.status==="verified").map(f=>({
    id:f.id,name:f.friendly_name||"Autenticador",createdAt:f.created_at
  }));
}
const earlier=(a:Factor,b:Factor)=>Date.parse(a.createdAt)<Date.parse(b.createdAt);

export default function SecurityPage(){
  const {user,loginFactorId,signOut}=useAuth();
  const [factors,setFactors]=useState<Factor[]>([]);
  const [enrollment,setEnrollment]=useState<Enrollment|null>(null);
  const [name,setName]=useState(newName);
  const [code,setCode]=useState("");
  const [removeId,setRemoveId]=useState("");
  const [confirmed,setConfirmed]=useState(false);
  const [busy,setBusy]=useState(false);
  const [ready,setReady]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const operation=useRef(false);
  const actorId=user?.id;

  const requireAal2=useCallback(async()=>{
    if(!actorId)throw new Error("Sesión no autorizada.");
    const {data:{user:current},error:userError}=await supabase.auth.getUser();
    if(userError||current?.id!==actorId)throw new Error("Sesión no autorizada.");
    const {data,error}=await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if(error||data?.currentLevel!=="aal2")throw new Error("Se requiere verificación en dos pasos.");
  },[actorId]);

  useEffect(()=>{
    let active=true;
    let refreshTimer:ReturnType<typeof setTimeout>|undefined;
    async function checkSession(){
      try{
        await requireAal2();
        const items=await listVerified();
        if(active){setFactors(items);setReady(true);}
      }catch{
        if(active){
          setReady(false);setEnrollment(null);setCode("");setFactors([]);
          setConfirmed(false);setRemoveId("");setError("No se pudo confirmar tu sesión. Vuelve a iniciar sesión.");
        }
      }
    }
    void checkSession();
    // Schedule Auth calls outside the auth callback to avoid competing with refresh's lock.
    const {data:{subscription}}=supabase.auth.onAuthStateChange((event,session)=>{
      if(!active)return;
      if(event==="SIGNED_OUT"||!session||session.user.id!==actorId){
        setReady(false);setEnrollment(null);setCode("");setFactors([]);
        setConfirmed(false);setRemoveId("");
      }else if(event==="TOKEN_REFRESHED"||event==="USER_UPDATED"){
        clearTimeout(refreshTimer);
        refreshTimer=setTimeout(()=>void checkSession(),0);
      }
    });
    return ()=>{active=false;clearTimeout(refreshTimer);subscription.unsubscribe();};
  },[actorId,requireAal2]);

  function begin(){
    if(operation.current||!ready)return false;
    operation.current=true;setBusy(true);setError("");setNotice("");return true;
  }
  function finish(){operation.current=false;setBusy(false);}
  async function start(e:FormEvent){
    e.preventDefault();if(enrollment||!begin())return;
    try{
      await requireAal2();
      const label=name.trim();
      if(!label||label.length>40)throw new Error();
      const current=await listVerified();
      if(!current.length||current.some(f=>f.name.toLowerCase()===label.toLowerCase()))throw new Error();
      const {data,error}=await supabase.auth.mfa.enroll({factorType:"totp",friendlyName:label});
      if(error||!data?.totp||!data.totp.qr_code.startsWith("data:image/"))throw new Error();
      await requireAal2();
      setEnrollment({id:data.id,qr:data.totp.qr_code});setCode("");
    }catch{setError("No se pudo agregar el autenticador. Revisa la sesión o elige un nombre distinto. El anterior no se ha retirado.");}
    finally{finish();}
  }
  async function verifyNew(e:FormEvent){
    e.preventDefault();
    if(!enrollment||!/^\d{6}$/.test(code)||!begin())return;
    const id=enrollment.id;
    try{
      await requireAal2();
      const {error}=await supabase.auth.mfa.challengeAndVerify({factorId:id,code});
      if(error)throw new Error();
      await requireAal2();
      const items=await listVerified();
      if(!items.some(f=>f.id===id))throw new Error();
      setEnrollment(null);setCode("");setFactors(items);
      setNotice("Nuevo autenticador verificado. Cierra sesión y vuelve a entrar seleccionando el nuevo antes de retirar el anterior.");
    }catch{
      setCode("");setError("No se pudo confirmar el nuevo autenticador. Revisa el código y actualiza la lista si el resultado es incierto. Conserva el anterior.");
    }finally{finish();}
  }
  async function retire(e:FormEvent){
    e.preventDefault();
    if(!confirmed||!removeId||!loginFactorId||!/^\d{6}$/.test(code)||!begin())return;
    const keepId=loginFactorId,oldId=removeId,retirementCode=code;
    try{
      // Serialize retirements for this account in tabs of the same browser.
      // The Auth API does not offer an atomic cross-device conditional deletion.
      if(!navigator.locks)throw new Error();
      await navigator.locks.request("cleaning-manager-totp-rotation:"+actorId,{ifAvailable:true},async lock=>{
        if(!lock)throw new Error();
        const isSafe=(items:Factor[])=>{
          const old=items.find(f=>f.id===oldId),keep=items.find(f=>f.id===keepId);
          return items.length>=2&&old&&keep&&old.id!==keep.id&&earlier(old,keep);
        };
        await requireAal2();
        if(!isSafe(await listVerified()))throw new Error();
        const {error}=await supabase.auth.mfa.challengeAndVerify({factorId:keepId,code:retirementCode});
        if(error)throw new Error();
        await requireAal2();
        if(!isSafe(await listVerified()))throw new Error();
        const {error:removeError}=await supabase.auth.mfa.unenroll({factorId:oldId});
        if(removeError)throw new Error();
        setCode("");setConfirmed(false);setRemoveId("");
        // No cached AAL2 session should be relied on after retirement.
        const signOutError=await signOut();
        if(signOutError){
          setReady(false);setFactors([]);setEnrollment(null);
          setError("El autenticador anterior se retiró, pero no se pudo cerrar la sesión. Cierra sesión manualmente y entra con el nuevo.");
        }
      });
    }catch{
      setCode("");setConfirmed(false);setError("No se pudo completar el retiro. Comprueba tu sesión y actualiza la lista antes de intentar otra vez. No hagas la rotación desde otro dispositivo al mismo tiempo.");
      try{await requireAal2();setFactors(await listVerified());}catch{setReady(false);setEnrollment(null);setFactors([]);}
    }finally{finish();}
  }

  const retained=factors.find(f=>f.id===loginFactorId);
  const older=retained?factors.filter(f=>earlier(f,retained)):[];
  return <section className="mx-auto max-w-xl space-y-5">
    <p className="text-sm text-slate-500">Mi cuenta &gt; Seguridad</p>
    <h1 className="text-2xl font-bold">Seguridad de mi cuenta</h1>
    <p>Agrega un autenticador nuevo, verifica su código e inicia sesión con él antes de retirar el anterior. No compartas códigos ni imágenes QR. Hazlo desde un solo dispositivo.</p>
    {error&&<p role="alert" className="text-red-700">{error}</p>}
    {notice&&<p role="status" className="text-green-700">{notice}</p>}
    {!ready?<p className="text-slate-600">Verificando acceso seguro… Si no continúa, cierra sesión y vuelve a entrar.</p>:<>
      <div className="rounded-xl border bg-white p-4">
        <h2 className="font-bold">Autenticadores verificados</h2>
        {factors.length?<ul className="mt-2 space-y-2">{factors.map(f=><li key={f.id} className="flex flex-wrap items-center justify-between gap-2"><span>{f.name}</span><span className="rounded bg-green-50 px-2 py-1 text-xs text-green-800">Verificado</span></li>)}</ul>:<p>No hay autenticadores verificados disponibles.</p>}
      </div>
      {!enrollment?<form onSubmit={start} className="space-y-3 rounded-xl border bg-white p-4">
        <label className="block">Nombre del nuevo autenticador<input className="field mt-1" required maxLength={40} value={name} disabled={busy} onChange={e=>setName(e.target.value)}/></label>
        <button className="btn-primary" disabled={busy||!factors.length}>Agregar autenticador</button>
      </form>:<form onSubmit={verifyNew} className="space-y-3 rounded-xl border bg-white p-4">
        <p>Escanea el QR en tu teléfono. No lo captures ni compartas.</p>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={enrollment.qr} alt="QR privado del nuevo autenticador" className="mx-auto max-w-56"/>
        <label className="block">Código del nuevo autenticador<input className="field mt-1" autoComplete="one-time-code" required pattern="[0-9]{6}" inputMode="numeric" maxLength={6} value={code} disabled={busy} onChange={e=>setCode(e.target.value.replace(/\D/g,""))}/></label>
        <button className="btn-primary" disabled={busy}>Verificar nuevo</button>
        <button type="button" className="btn-outline ml-2" disabled={busy} onClick={()=>{setEnrollment(null);setCode("");setNotice("QR cerrado. El factor pendiente no se verificó ni se retiró ningún factor anterior. Si necesitas otro QR utiliza un nombre distinto.");}}>Cancelar registro</button>
      </form>}
      {!enrollment&&factors.length>=2&&(older.length&&retained?<form onSubmit={retire} className="space-y-3 rounded-xl border bg-white p-4">
        <h2 className="font-bold">Retirar un autenticador anterior</h2>
        <p>Conservarás: <strong>{retained.name}</strong> (usado para iniciar sesión).</p>
        <label className="block">Autenticador que retirarás<select className="field mt-1" required value={removeId} disabled={busy} onChange={e=>{setRemoveId(e.target.value);setConfirmed(false);setCode("");}}><option value="">Selecciona</option>{older.map(f=><option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
        <label className="block">Código del autenticador que conservarás<input className="field mt-1" autoComplete="one-time-code" required pattern="[0-9]{6}" inputMode="numeric" maxLength={6} value={code} disabled={busy} onChange={e=>setCode(e.target.value.replace(/\D/g,""))}/></label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/>Confirmo que inicié sesión con el autenticador nuevo y que retirar el anterior cerrará mi sesión.</label>
        <button className="btn-outline" disabled={busy||!confirmed||!removeId||!/^\d{6}$/.test(code)}>Retirar autenticador seleccionado</button>
      </form>:<div className="rounded-xl border bg-white p-4"><p>Para retirar el anterior, cierra sesión y vuelve a entrar seleccionando el autenticador nuevo. El retiro permanecerá bloqueado hasta entonces.</p></div>)}
    </>}
  </section>;
}
