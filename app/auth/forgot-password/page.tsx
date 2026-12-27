"use client";

import {useState} from "react";
import type {FormEvent} from "react";
import Link from "next/link";
import {supabase} from "@/lib/supabase";

export default function ForgotPassword(){
  const [email,setEmail]=useState("");
  const [busy,setBusy]=useState(false);
  const [sent,setSent]=useState(false);
  const [error,setError]=useState("");

  async function sendRecovery(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    setBusy(true);setError("");
    const {error:failure}=await supabase.auth.resetPasswordForEmail(email.trim(),{
      redirectTo:window.location.origin+"/auth/accept"
    });
    setBusy(false);
    if(failure){
      // Avoid exposing whether a user account exists.
      setError("No se pudo completar la solicitud ahora. Espera un momento e intenta otra vez.");
      return;
    }
    setSent(true);
  }

  return <main className="grid min-h-screen place-items-center bg-slate-100 px-4 py-12">
    <section className="w-full max-w-md rounded-2xl border bg-white p-8 shadow-sm">
      <h1 className="text-2xl font-bold">Recuperar contraseña</h1>
      <p className="mt-2 text-sm text-slate-600">
        Te enviaremos un enlace para configurar una contraseña nueva.
        Solo funcionará con cuentas ya existentes.
      </p>
      {sent?<p role="status" className="mt-5 text-sm text-green-800">
        Si este correo tiene una cuenta, recibirás un enlace para restablecer la contraseña.
        Revisa tu bandeja de entrada y correo no deseado.
      </p>:<form onSubmit={sendRecovery} className="mt-6 space-y-4">
        <label className="block text-sm font-medium" htmlFor="recovery-email">
          Correo electrónico
          <input id="recovery-email" type="email" autoComplete="email"
            required className="field mt-2" value={email}
            onChange={e=>setEmail(e.target.value)}/>
        </label>
        {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
        <button type="submit" disabled={busy} className="btn-primary w-full">
          {busy?"Enviando…":"Enviar enlace de recuperación"}
        </button>
      </form>}
      <p className="mt-5 text-sm">
        <Link href="/login" className="underline underline-offset-2">Volver al inicio de sesión</Link>
      </p>
    </section>
  </main>;
}
