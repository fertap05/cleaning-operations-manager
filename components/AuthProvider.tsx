"use client";

import {createContext,useCallback,useContext,useEffect,useRef,useState} from "react";
import type {ReactNode} from "react";
import type {User} from "@supabase/supabase-js";
import {usePathname} from "next/navigation";
import {supabase} from "@/lib/supabase";

type Enrollment = {factorId:string;qr:string;secret:string};
type AuthValue = {
  user:User|null;
  loading:boolean;
  mfaRequired:boolean;
  hasVerifiedFactor:boolean;
  signIn:(email:string,password:string)=>Promise<string|null>;
  enrollMfa:()=>Promise<{data?:Enrollment;error?:string}>;
  verifyMfa:(code:string,factorId?:string)=>Promise<string|null>;
  signOut:()=>Promise<void>;
};
const Context=createContext<AuthValue|null>(null);
export function useAuth(){
  const ctx=useContext(Context);
  if(!ctx)throw new Error("Auth provider missing");
  return ctx;
}
export default function AuthProvider({children}:{children:ReactNode}){
  const pathname=usePathname();
  const [user,setUser]=useState<User|null>(null);
  const [loading,setLoading]=useState(true);
  const [mfaRequired,setMfaRequired]=useState(false);
  const [hasVerifiedFactor,setHasVerifiedFactor]=useState(false);
  const enrollingFactor=useRef<string|null>(null);

  const validateSession=useCallback(async(current:User|null):Promise<boolean>=>{
    // Only /auth/accept may use an invited identity before allowlisting.
    // RLS on business tables still denies non-members.
    if(pathname==="/auth/accept"){setUser(null);setMfaRequired(false);setHasVerifiedFactor(false);return false;}
    if(!current){setUser(null);setMfaRequired(false);setHasVerifiedFactor(false);return false;}
    const {data:member,error:memberError}=await supabase.from("admin_users")
      .select("role").eq("user_id",current.id).maybeSingle();
    if(memberError||!member){
      await supabase.auth.signOut();
      setUser(null);setMfaRequired(false);setHasVerifiedFactor(false);
      return false;
    }
    const {data:level,error:levelError}=await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if(levelError)throw levelError;
    if(level.currentLevel==="aal2"){
      setUser(current);setMfaRequired(false);setHasVerifiedFactor(true);
      return true;
    }
    const {data:factors,error:factorError}=await supabase.auth.mfa.listFactors();
    if(factorError)throw factorError;
    setUser(null);setMfaRequired(true);
    setHasVerifiedFactor((factors.totp||[]).length>0);
    return true;
  },[pathname]);

  useEffect(()=>{
    let active=true;
    const init=async()=>{
      try{
        const {data:{user:current},error}=await supabase.auth.getUser();
        if(error)throw error;
        if(active)await validateSession(current);
      }catch{
        if(active){setUser(null);setMfaRequired(false);}
      }finally{if(active)setLoading(false);}
    };
    void init();
    const {data:{subscription}}=supabase.auth.onAuthStateChange(event=>{
      if(event==="SIGNED_OUT"&&active){
        setUser(null);setMfaRequired(false);setHasVerifiedFactor(false);
        enrollingFactor.current=null;setLoading(false);
      }
    });
    return ()=>{active=false;subscription.unsubscribe();};
  },[validateSession]);

  const signIn=async(email:string,password:string)=>{
    const {data,error}=await supabase.auth.signInWithPassword({email,password});
    if(error)return "No se pudo iniciar sesión. Revisa el correo y la contraseña.";
    try{
      const permitted=await validateSession(data.user);
      if(!permitted)return "Tu cuenta está autenticada, pero aún no tiene acceso administrativo autorizado.";
      return null;
    }catch{
      await supabase.auth.signOut();
      return "No se pudo verificar la seguridad de esta cuenta.";
    }
  };

  const enrollMfa=async()=>{
    const {data:member,error:authError}=await supabase.from("admin_users")
      .select("user_id").maybeSingle();
    if(authError||!member)return {error:"La cuenta no está autorizada."};

    // A failed/abandoned enrollment leaves an unverified factor in Supabase.
    // Remove ONLY unverified TOTP factors before generating a new QR.
    // Never revoke an already verified factor from this enrollment flow.
    const {data:oldFactors,error:factorError}=await supabase.auth.mfa.listFactors();
    if(factorError||!oldFactors)return {error:"No se pudieron revisar los factores de autenticación."};
    for(const factor of oldFactors.all.filter(f=>f.factor_type==="totp"&&f.status==="unverified")){
      const {error:removeError}=await supabase.auth.mfa.unenroll({factorId:factor.id});
      if(removeError)return {error:"No se pudo reiniciar la configuración MFA. No continúes con el código anterior."};
    }
    const {data,error}=await supabase.auth.mfa.enroll({
      factorType:"totp",friendlyName:"Cleaning Manager"
    });
    if(error||!data||!data.totp)return {error:"No se pudo configurar el segundo factor."};
    enrollingFactor.current=data.id;
    return {data:{factorId:data.id,qr:data.totp.qr_code,secret:data.totp.secret}};
  };

  const verifyMfa=async(code:string,enrollmentFactorId?:string)=>{
    if(!/^\d{6}$/.test(code))return "Introduce los 6 números de tu aplicación de autenticación.";
    let factorId=enrollmentFactorId||enrollingFactor.current;
    if(!factorId){
      const {data,error}=await supabase.auth.mfa.listFactors();
      if(error)return "No se pudieron consultar los factores de acceso.";
      factorId=data.totp?.[0]?.id||null;
    }
    if(!factorId)return "Se perdió la configuración MFA. Cierra sesión, vuelve a entrar y genera un QR nuevo.";
    const {error}=await supabase.auth.mfa.challengeAndVerify({factorId,code});
    if(error)return "El código no es válido o ya caducó.";
    enrollingFactor.current=null;
    const {data:{user:current}}=await supabase.auth.getUser();
    try{
      await validateSession(current);
      return null;
    }catch{return "No se pudo completar la validación del acceso.";}
  };

  const signOut=async()=>{
    await supabase.auth.signOut();
    enrollingFactor.current=null;
    setUser(null);setMfaRequired(false);setHasVerifiedFactor(false);
  };
  return <Context.Provider value={{user,loading,mfaRequired,hasVerifiedFactor,signIn,enrollMfa,verifyMfa,signOut}}>
    {children}
  </Context.Provider>;
}
