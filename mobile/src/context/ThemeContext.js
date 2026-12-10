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
const common = {buttonText:'#FFFFFF', buttonBg:'#08766B', buttonPressed:'#065C54', hero:'#124B48', heroGradient:Object.freeze(['#124B48','#0D3B3B']), heroInk:'#F1FAF8', heroMuted:'#C1E1D9', heroLine:'#49726D', white:'#FFFFFF'};
export const themeColors = Object.freeze({
  light: Object.freeze({...common, background:'#F4F8F7', surface:'#FFFFFF', secondarySurface:'#E5EFEC', iconBg:'#E5EFEC', primary:'#08766B', secondaryAccent:'#0D9488', textPrimary:'#102D2A', textSecondary:'#506D68', border:'#D5E3DF', input:'#FFFFFF', placeholder:'#607973', selection:'#DCEFE9', disabled:'#DCE5E2', disabledText:'#526C67', overlay:'rgba(13,40,37,0.48)', success:'#166747', warning:'#8C520C', danger:'#B4232C', info:'#225C93', successSurface:'#E4F3EA', warningSurface:'#FFF2D7', dangerSurface:'#FCE8E8', infoSurface:'#E7F0FB', shadow:'#123D36', shadowOpacity:0.07, isDark:false}),
  dark: Object.freeze({...common, background:'#071E22', surface:'#102D32', secondarySurface:'#173B40', iconBg:'#173B40', primary:'#2DD4BF', secondaryAccent:'#14B8A6', textPrimary:'#EAF5F3', textSecondary:'#A3C1BF', border:'#31565A', input:'#102D32', placeholder:'#A3C1BF', selection:'#214C49', disabled:'#244449', disabledText:'#A3C1BF', overlay:'rgba(3,16,19,0.78)', success:'#78DFAD', warning:'#F5CB83', danger:'#FFA4AB', info:'#9ACAF6', successSurface:'#173F36', warningSurface:'#453A29', dangerSurface:'#492B32', infoSurface:'#1E3A50', shadow:'#021317', shadowOpacity:0.18, isDark:true}),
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
