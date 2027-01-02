"use client";

import {createContext,useCallback,useContext,useEffect,useRef,useState} from "react";
import type {ReactNode} from "react";
import type {User} from "@supabase/supabase-js";
import {usePathname} from "next/navigation";
import {supabase} from "@/lib/supabase";

type VerifiedFactor = {id:string;friendlyName:string};
type Enrollment = {factorId:string;qr:string};
type AuthValue = {
  user:User|null;
  loading:boolean;
  mfaRequired:boolean;
  hasVerifiedFactor:boolean;
  verifiedFactors:VerifiedFactor[];
  loginFactorId:string|null;
  signIn:(email:string,password:string)=>Promise<string|null>;
  enrollMfa:()=>Promise<{data?:Enrollment;error?:string}>;
  verifyMfa:(code:string,factorId?:string)=>Promise<string|null>;
  signOut:()=>Promise<string|null>;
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
  const [verifiedFactors,setVerifiedFactors]=useState<VerifiedFactor[]>([]);
  const enrollingFactor=useRef<string|null>(null);
  const [loginFactorId,setLoginFactorId]=useState<string|null>(null);

  const validateSession=useCallback(async(current:User|null):Promise<boolean>=>{
    // Only /auth/accept may use an invited identity before allowlisting.
    // RLS on business tables still denies non-members.
    if(pathname==="/auth/accept"){setUser(null);setMfaRequired(false);setHasVerifiedFactor(false);setVerifiedFactors([]);setLoginFactorId(null);return false;}
    if(!current){setUser(null);setMfaRequired(false);setHasVerifiedFactor(false);setVerifiedFactors([]);setLoginFactorId(null);return false;}
    const {data:member,error:memberError}=await supabase.from("admin_users")
      .select("role").eq("user_id",current.id).maybeSingle();
    if(memberError||!member){
      await supabase.auth.signOut();
      setUser(null);setMfaRequired(false);setHasVerifiedFactor(false);setVerifiedFactors([]);setLoginFactorId(null);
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
    setUser(null);setLoginFactorId(null);setMfaRequired(true);
    setHasVerifiedFactor((factors.totp||[]).length>0);
    setVerifiedFactors((factors.totp||[]).map(f=>({id:f.id,friendlyName:f.friendly_name||"Autenticador"})));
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
        if(active){setUser(null);setMfaRequired(false);setLoginFactorId(null);}
      }finally{if(active)setLoading(false);}
    };
    void init();
    const {data:{subscription}}=supabase.auth.onAuthStateChange(event=>{
      if(event==="SIGNED_OUT"&&active){
        setUser(null);setMfaRequired(false);setHasVerifiedFactor(false);setVerifiedFactors([]);setLoginFactorId(null);
        enrollingFactor.current=null;setLoading(false);
      }
    });
    return ()=>{active=false;subscription.unsubscribe();};
  },[validateSession]);

  const signIn=async(email:string,password:string)=>{
    setLoginFactorId(null);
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
    return {data:{factorId:data.id,qr:data.totp.qr_code}};
  };

  const verifyMfa=async(code:string,enrollmentFactorId?:string)=>{
    if(!/^\d{6}$/.test(code))return "Introduce los 6 números de tu aplicación de autenticación.";
    let factorId=enrollingFactor.current;
    if(!factorId){
      const {data,error}=await supabase.auth.mfa.listFactors();
      if(error)return "No se pudieron consultar los factores de acceso.";
      const options=data.totp||[];
      if(enrollmentFactorId&&!options.some(f=>f.id===enrollmentFactorId))return "El autenticador seleccionado ya no está disponible. Vuelve a iniciar sesión.";
      factorId=enrollmentFactorId||(options.length===1?options[0].id:null);
      if(options.length>1&&!factorId)return "Selecciona el autenticador que estás usando.";
    }
    if(!factorId)return "Se perdió la configuración MFA. Cierra sesión, vuelve a entrar y genera un QR nuevo.";
    const {error}=await supabase.auth.mfa.challengeAndVerify({factorId,code});
    if(error)return "El código no es válido o ya caducó.";
    enrollingFactor.current=null;
    const {data:{user:current}}=await supabase.auth.getUser();
    try{
      const permitted=await validateSession(current);
      const {data:level,error:levelError}=await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if(!permitted||levelError||level.currentLevel!=="aal2")return "No se pudo confirmar el acceso con MFA.";
      setLoginFactorId(factorId);
      return null;
    }catch{return "No se pudo completar la validación del acceso.";}
  };

  const signOut=async()=>{
    setLoginFactorId(null);
    try{
      const {error}=await supabase.auth.signOut();
      if(error)return "No se pudo cerrar la sesión. Inténtalo de nuevo.";
      enrollingFactor.current=null;
      setUser(null);setMfaRequired(false);setHasVerifiedFactor(false);setVerifiedFactors([]);
      return null;
    }catch{return "No se pudo cerrar la sesión. Inténtalo de nuevo.";}
  };
  return <Context.Provider value={{user,loading,mfaRequired,hasVerifiedFactor,verifiedFactors,loginFactorId,signIn,enrollMfa,verifyMfa,signOut}}>
    {children}
  </Context.Provider>;
}
