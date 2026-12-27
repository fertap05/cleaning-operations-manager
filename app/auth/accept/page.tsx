"use client";
import {useEffect,useState} from "react";
import type {FormEvent} from "react";
import Link from "next/link";
import {useRouter} from "next/navigation";
import {supabase} from "@/lib/supabase";

// Public enrollment page: no business-table queries or signup capability.
export default function AcceptInvitationPage(){
  const router=useRouter();
  const [status,setStatus]=useState<"checking"|"ready"|"invalid">("checking");
  const [password,setPassword]=useState("");
  const [confirm,setConfirm]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");

  useEffect(()=>{
    let active=true;
    const hash=new URLSearchParams(window.location.hash.slice(1));
    const query=new URLSearchParams(window.location.search);
    if(hash.has("error")||query.has("error")){
      Promise.resolve().then(()=>{if(active)setStatus("invalid");});
      return ()=>{active=false;};
    }
    const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,session)=>{
      if(active&&session?.user)setStatus("ready");
    });
    void supabase.auth.getSession().then(({data,error})=>{
      if(!active)return;
      setStatus(!error&&data.session?"ready":"invalid");
    }).catch(()=>{if(active)setStatus("invalid");});
    return ()=>{active=false;subscription.unsubscribe();};
  },[]);

  async function submit(event:FormEvent<HTMLFormElement>){
    event.preventDefault();setError("");
    if(password.length<12){setError("La contraseña necesita al menos 12 caracteres.");return;}
    if(password!==confirm){setError("Las contraseñas no coinciden.");return;}
    setBusy(true);
    const {error:changeError}=await supabase.auth.updateUser({password});
    if(changeError){setBusy(false);setError("No se pudo guardar la contraseña. Solicita una invitación nueva.");return;}
    await supabase.auth.signOut();
    router.replace("/login");
  }
  return <main className="grid min-h-screen place-items-center bg-slate-100 p-4">
    <section className="w-full max-w-md rounded-2xl border bg-white p-8 shadow-sm">
      <h1 className="text-2xl font-bold">Activar cuenta</h1>
      <p className="mt-2 text-sm text-slate-600">Cleaning Manager — configura tu contraseña personal.</p>
      {status==="checking"&&<p className="mt-5 text-sm">Verificando invitación…</p>}
      {status==="invalid"&&<div className="mt-5 space-y-3">
        <p role="alert" className="text-sm text-red-700">
          El enlace es inválido o caducó. Solicita uno nuevo desde Staging.
        </p>
        <Link href="/login" className="btn-outline inline-block">Ir al login</Link>
      </div>}
      {status==="ready"&&<form className="mt-6 space-y-4" onSubmit={submit}>
        <label className="block text-sm font-medium" htmlFor="password">
          Contraseña nueva
          <input className="field mt-2" id="password" autoComplete="new-password"
            type="password" required minLength={12} value={password}
            onChange={e=>setPassword(e.target.value)}/>
        </label>
        <label className="block text-sm font-medium" htmlFor="confirm">
          Confirmar contraseña
          <input className="field mt-2" id="confirm" autoComplete="new-password"
            type="password" required minLength={12} value={confirm}
            onChange={e=>setConfirm(e.target.value)}/>
        </label>
        {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
        <button type="submit" className="btn-primary w-full" disabled={busy}>
          {busy?"Guardando…":"Configurar contraseña"}
        </button>
      </form>}
    </section>
  </main>;
}
