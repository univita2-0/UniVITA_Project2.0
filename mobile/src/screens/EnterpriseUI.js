import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator, useWindowDimensions } from 'react-native';
import { useTheme, design } from '../context/ThemeContext';

export function AppearanceOptions({compact=false}) {
  const {mode,setMode,colors}=useTheme();
  const {width,fontScale}=useWindowDimensions();
  const stacked=width<340 || fontScale>1.25;
  return <View style={{gap:8}}>
    {!compact && <Text style={{color:colors.textSecondary,fontSize:13,lineHeight:19}}>Choose your preferred appearance or follow your phone’s settings.</Text>}
    <View style={{flexDirection:stacked?'column':'row',gap:8}} accessibilityRole="radiogroup">
      {[['light','Light'],['dark','Dark teal'],['system','System']].map(([key,label])=><TouchableOpacity key={key} accessibilityRole="radio" accessibilityLabel={key==='system'?'System default':label} accessibilityState={{checked:mode===key}} activeOpacity={0.8} onPress={()=>setMode(key)} style={{flex:stacked?0:1,minHeight:48,paddingHorizontal:8,paddingVertical:10,alignItems:'center',justifyContent:'center',borderRadius:design.radius.control,backgroundColor:mode===key?colors.selection:colors.surface,borderWidth:1,borderColor:mode===key?colors.primary:colors.border}}><Text style={{fontSize:13,fontWeight:mode===key?'700':'500',color:mode===key?colors.primary:colors.textPrimary,textAlign:'center'}}>{label}{mode===key?' ✓':''}</Text></TouchableOpacity>)}
    </View>
  </View>;
}
export function StatePanel({title,description,loading=false,actionLabel,onAction}) {
  const {colors}=useTheme();
  return <View style={{padding:24,gap:10,alignItems:'flex-start',borderRadius:design.radius.card,backgroundColor:colors.surface,borderColor:colors.border,borderWidth:1}} accessibilityLiveRegion="polite">
    {loading && <ActivityIndicator color={colors.primary}/>}
    <Text style={{fontSize:16,fontWeight:'600',color:colors.textPrimary}}>{title}</Text>
    {!!description&&<Text style={{fontSize:14,lineHeight:21,color:colors.textSecondary}}>{description}</Text>}
    {!!onAction && !!actionLabel && <TouchableOpacity accessibilityRole="button" onPress={onAction} style={{minHeight:48,justifyContent:'center'}}><Text style={{fontSize:14,fontWeight:'600',color:colors.primary}}>{actionLabel}</Text></TouchableOpacity>}
  </View>;
}

export function FormSectionHeading({children}) {
  const {colors}=useTheme();
  return <View style={{marginTop:16,paddingTop:12,borderTopWidth:1,borderTopColor:colors.border}}><Text accessibilityRole="header" style={{fontSize:16,lineHeight:22,fontWeight:"600",color:colors.textPrimary}}>{children}</Text></View>;
}
