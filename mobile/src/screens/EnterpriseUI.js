import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator, Switch } from 'react-native';
import { useTheme, design } from '../context/ThemeContext';

export function AppearanceOptions({compact=false}) {
  const {isDark,setMode,colors}=useTheme();
  return <View style={{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:12,minHeight:56,paddingHorizontal:14,paddingVertical:8,backgroundColor:colors.surface,borderColor:colors.border,borderWidth:1,borderRadius:design.radius.control}}>
    <Text style={{color:colors.textPrimary,fontSize:14,fontFamily:'Inter_18pt-Medium',flexShrink:1}}>{isDark?'Dark mode':'Light mode'}</Text>
    <Switch accessibilityLabel="Dark mode" accessibilityHint="Switch between light and dark appearance" value={isDark} onValueChange={enabled=>setMode(enabled?'dark':'light')} trackColor={{false:colors.border,true:'#0F766E'}} thumbColor="#FFFFFF" ios_backgroundColor={colors.border}/>
  </View>;
}
export function StatePanel({title,description,loading=false,actionLabel,onAction}) {
  const {colors}=useTheme();
  return <View style={{padding:20,gap:8,alignItems:'flex-start',borderRadius:design.radius.card,backgroundColor:colors.surface,borderColor:colors.border,borderWidth:1}} accessibilityLiveRegion="polite">
    {loading && <ActivityIndicator color={colors.primary}/>}
    <Text style={{fontSize:16,fontWeight:'500',color:colors.textPrimary}}>{title}</Text>
    {!!description&&<Text style={{fontSize:14,lineHeight:21,color:colors.textSecondary}}>{description}</Text>}
    {!!onAction && !!actionLabel && <TouchableOpacity accessibilityRole="button" onPress={onAction} style={{minHeight:48,justifyContent:'center'}}><Text style={{fontSize:14,fontWeight:'500',color:colors.primary}}>{actionLabel}</Text></TouchableOpacity>}
  </View>;
}

export function FormSectionHeading({children}) {
  const {colors}=useTheme();
  return <View style={{marginTop:16,paddingTop:12,borderTopWidth:1,borderTopColor:colors.border}}><Text accessibilityRole="header" style={{fontSize:16,lineHeight:22,fontWeight:"600",color:colors.textPrimary}}>{children}</Text></View>;
}
