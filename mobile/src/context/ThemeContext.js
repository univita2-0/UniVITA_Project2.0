import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useColorScheme } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

// A device-wide appearance preference, separate from account/session storage.
export const APPEARANCE_KEY = '@univita_appearance_v2';
export const APPEARANCE_MODES = Object.freeze(['system', 'light', 'dark']);
export const design = Object.freeze({
  space: Object.freeze({ xs:4, sm:8, md:12, lg:16, xl:24, xxl:32 }),
  radius: Object.freeze({ control:10, card:16, sheet:20, small:6 }),
  type: Object.freeze({ caption:12, label:13, body:14, section:16, title:22, display:30 }),
  touch:48,
});
const common = {brand:'#0F172A', brandAccent:'#0D9488', buttonText:'#FFFFFF', attendanceButton:'#0F766E', hero:'#0F172A', heroGradient:Object.freeze(['#0F172A','#1E293B']), heroInk:'#F8FAFC', heroMuted:'#CBD5E1', heroLine:'#475569', white:'#FFFFFF'};
export const themeColors = Object.freeze({
  light: Object.freeze({...common, background:'#F8FAFC', surface:'#FFFFFF', secondarySurface:'#F1F5F9', elevatedSurface:'#FFFFFF', iconBg:'#F1F5F9', primary:'#0F766E', secondaryAccent:'#0D9488', buttonBg:'#0F172A', buttonPressed:'#334155', textPrimary:'#0F172A', textSecondary:'#475569', muted:'#64748B', border:'#E2E8F0', input:'#FFFFFF', placeholder:'#64748B', selection:'#F0FDFA', disabled:'#E2E8F0', disabledText:'#475569', overlay:'rgba(15,23,42,0.48)', success:'#166534', warning:'#92400E', danger:'#B4232C', info:'#1D4E89', successSurface:'#DCFCE7', warningSurface:'#FEF3C7', dangerSurface:'#FEE2E2', infoSurface:'#DBEAFE', shadow:'#0F172A', shadowOpacity:0.06, isDark:false}),
  dark: Object.freeze({...common, background:'#0F172A', surface:'#1E293B', secondarySurface:'#263449', elevatedSurface:'#334155', iconBg:'#263449', primary:'#2DD4BF', secondaryAccent:'#0D9488', buttonBg:'#0F766E', buttonPressed:'#115E59', textPrimary:'#F8FAFC', textSecondary:'#CBD5E1', muted:'#94A3B8', border:'#334155', input:'#1E293B', placeholder:'#94A3B8', selection:'#134E4A', disabled:'#334155', disabledText:'#CBD5E1', overlay:'rgba(15,23,42,0.82)', success:'#86EFAC', warning:'#FCD34D', danger:'#FDA4AF', info:'#93C5FD', successSurface:'#164231', warningSurface:'#49371C', dangerSurface:'#4C2634', infoSurface:'#243C60', shadow:'#020617', shadowOpacity:0.15, isDark:true}),
});
export const resolveAppearance = (mode, system) => mode === 'dark' || (mode === 'system' && system === 'dark');
export const ThemeContext = createContext({isDark:false, mode:'system', ready:false, colors:themeColors.light, setMode:()=>{}, toggleTheme:()=>{}});
export const useTheme = () => useContext(ThemeContext);
export function ThemeProvider({children}) {
  const system = useColorScheme();
  const [mode,setModeState] = useState('system');
  const [ready,setReady] = useState(false);
  const touched = useRef(false);
  const writeQueue = useRef(Promise.resolve());
  useEffect(()=>{
    let live=true;
    (async()=>{
      try {
        const stored=await AsyncStorage.getItem(APPEARANCE_KEY);
        if(live && !touched.current && APPEARANCE_MODES.includes(stored)) setModeState(stored);
      } catch (_) {} finally {if(live)setReady(true);}
    })();
    return ()=>{live=false;};
  },[]);
  const setMode=useCallback(next=>{
    if(!APPEARANCE_MODES.includes(next)) return;
    touched.current=true;
    setModeState(next);
    // Serialize writes so a rapid sequence of taps cannot restore a stale mode.
    writeQueue.current=writeQueue.current.catch(()=>{}).then(()=>AsyncStorage.setItem(APPEARANCE_KEY,next)).catch(()=>{});
  },[]);
  const isDark=resolveAppearance(mode,system);
  const toggleTheme=useCallback(()=>setMode(isDark?'light':'dark'),[isDark,setMode]);
  const value=useMemo(()=>({isDark,mode,ready,colors:isDark?themeColors.dark:themeColors.light,setMode,toggleTheme}),[isDark,mode,ready,setMode,toggleTheme]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}
export default ThemeContext;
