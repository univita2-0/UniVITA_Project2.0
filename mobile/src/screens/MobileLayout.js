import { useWindowDimensions } from 'react-native';
import { useMemo } from 'react';
// Logical dp, not physical pixels. Respect system font scaling.
export const mobileLayout = (width, height, fontScale = 1) => ({
  width, height, fontScale,
  narrow: width < 360 || fontScale > 1.25,
  short: height < 520,
  gutter: width < 360 ? 12 : 16,
  maxContent: 720,
});
export function useMobileLayout() {
  const { width, height, fontScale } = useWindowDimensions();
  return useMemo(() => mobileLayout(width, height, fontScale), [width, height, fontScale]);
}
export const mobilePeriod = record => {
  const start = String(record?.period_start || '').slice(0, 10);
  const end = String(record?.period_end || '').slice(0, 10);
  const valid = /^\d{4}-\d{2}-\d{2}$/;
  if (!valid.test(start) || !valid.test(end)) return record?.month_year || 'Period unavailable';
  const fmt = value => new Date(value + 'T12:00:00Z').toLocaleDateString('en-PH', {month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
  return `${fmt(start)} – ${fmt(end)}`;
};
export const paymentLabel = value => {
  const status = String(value || '').toLowerCase();
  return status === 'paid' ? 'Paid' : status === 'pending' ? 'Finalized · Awaiting payment' : 'Status unavailable';
};
export const mobileMoney = value => value == null || value === '' || !Number.isFinite(Number(value)) ? '—' : `₱${Number(value).toLocaleString('en-PH',{minimumFractionDigits:2,maximumFractionDigits:2})}`;
export const phDate = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(date);
  const v = type => parts.find(p=>p.type===type)?.value;
  return `${v('year')}-${v('month')}-${v('day')}`;
};
export const shiftPHDate = (date, days) => {
  const d = new Date(phDate(date)+'T12:00:00+08:00');
  d.setUTCDate(d.getUTCDate()+days);
  return phDate(d);
};

// Shared layout rules preserve screen-specific colors, semantics and API code.
// Apply only to the named style roles; never scale an entire screen using a fixed phone width.
// Keep theme objects stable for existing memoized screen styles. Do not change persisted theme preferences.
const paletteCache = new WeakMap();
export function mobilePalette(original, isLight) {
  if (!original || typeof original !== 'object') return original;
  const cached = paletteCache.get(original);
  if (cached?.isLight === isLight) return cached.value;
  const value = {...original, primary: isLight ? '#0F766E' : '#5EEAD4'};
  paletteCache.set(original,{isLight,value});
  return value;
}
export function responsiveMobileStyles(source, layout, screen, colors, isLight = true) {
  const out = Object.fromEntries(Object.entries(source).map(([key,value])=>[key,{...value}]));
  const set = (key, props) => { if (out[key]) Object.assign(out[key], props); };
  const contents = ['scroll','scrollContent','list','detailModalBody','passwordSheetBody'];
  if(screen==='RequestsScreen') contents.push('container');
  contents.forEach(k=>set(k,{width:'100%',maxWidth:layout.maxContent,alignSelf:'center',paddingHorizontal:layout.gutter}));
  const wraps = ['heroHeaderRow','glassBanner','cardHeader','sectionHeader','schedItemTop','schedItemBottom','monthlySummaryGrid','modalHeaderRow','modalHeader','primaryCardHeader','rowBetween','modalFooterActions','leaveTypeHeaderRow','reviewRow','balanceRow','headerRight','filterNavigator','alertHeader','alertFooter','tabContainer','groupHeaderRow'];
  wraps.forEach(k=>{if(out[k]?.flexDirection==='row')set(k,{flexWrap:'wrap',gap:8});});
  for(const [key,style] of Object.entries(out)) {
    if(typeof style.fontSize==='number' && style.fontSize>24) style.fontSize = /netPay|statValue|brandTitle/i.test(key)? (layout.narrow?24:28):20;
    if(typeof style.fontSize==='number' && style.fontSize>=12 && typeof style.lineHeight==='number' && style.lineHeight>style.fontSize*1.6) style.lineHeight=Math.ceil(style.fontSize*1.45);
    if(typeof style.borderRadius==='number' && style.borderRadius>12 && /card|modal|button|pill|input|chip|tab|banner|picker/i.test(key) && !/icon|avatar|circle|wrapper|badge/i.test(key))style.borderRadius=10;
    if(/card|modal|banner|reviewBox|input|picker/i.test(key)&&!/icon|avatar|circle|wrapper/i.test(key)){
      for(const prop of ['padding','paddingHorizontal','paddingVertical'])if(typeof style[prop]==='number' && style[prop]>16)style[prop]=layout.narrow?12:16;
    }
    if(/card|section|header|summary|navigator/i.test(key)&&typeof style.marginBottom==='number'&&style.marginBottom>18)style.marginBottom=16;
    if(/title|text|label|value|name|subtitle|reason|description/i.test(key)&&typeof style.fontSize==='number'){
      if(style.flexShrink===undefined)style.flexShrink=1;
      if(style.minWidth===undefined)style.minWidth=0;
    }
  }
  for(const k of ['title','headerTitle','detailModalTitle'])set(k,{fontSize:20,flexShrink:1,minWidth:0});
  for(const k of ['modalTitle','modalHeaderTitle','schedModalTitle'])set(k,{fontSize:17,flexShrink:1,minWidth:0});
  for(const k of ['backButton','backBtn','navButton','modalCloseBtn','closeButton','detailBackBtn','sheetClose','eyeBtn','eyeIconBtn','notificationBtn','themeToggle'])set(k,{minHeight:48,minWidth:48,alignItems:'center',justifyContent:'center',flexShrink:0});
  for(const k of ['submitBtn','signInButton','modalButton','actionButton','btnPillPrimary','btnPillOutline','modalBtnOutline','modalBtnFill','detailCloseBtn','closeBalancesBtn','btnCloseModal','modalCloseBottomBtn','logoutBtn','historyButton','balancesButton','viewDetailsBtn','rangeButton','typeChip','filterPill','tab','tabButton','datePicker','retryBtn','retryButton','btn']) {
    if(out[k]){set(k,{minHeight:48,justifyContent:'center'});if(typeof out[k].height==='number')delete out[k].height;}
  }
  for(const k of ['input','inputField','resetInput','firstLoginPasswordInput','otpInput','secInput','textArea']){
    if(!out[k])continue;
    if(k==='textArea'){set(k,{minHeight:100});delete out[k].height;}else {set(k,{minHeight:48});if(typeof out[k].height==='number')delete out[k].height;}
  }
  set('modalOverlay',{padding:layout.short?8:layout.gutter});
  set('headerSpacer',{width:48});
  set('bannerTimeText',{flexShrink:1});
  set('dateWrap',{flexShrink:1,minWidth:0});
  set('infoText',{flexShrink:1,minWidth:0});
  for(const k of ['modalContainer','modalCard','modalContent','detailModalContainer','calendarModalContent','schedModal','notifModal','balancesModal'])set(k,{width:'100%',maxWidth:560,maxHeight:layout.short?'98%':'90%',flexShrink:1});
  set('modalContent',{maxWidth:480});
  for(const k of ['reviewLabel','infoLabel','expandedLabel','tableLabel','receiptLabel','receiptLabelPremium'])if(out[k]?.fontSize)set(k,{flexShrink:1,maxWidth:'100%'});
  for(const k of ['reviewValue','infoValue','expandedValue','tableValue','receiptValue','receiptValueRed','receiptValuePremium','balanceDays'])if(out[k])set(k,{flexShrink:1,minWidth:0,maxWidth:'100%'});
  if(layout.narrow){
    for(const k of ['reviewRow','expandedRow','tableRow','receiptRow','infoRow','balanceRow']){
      if(out[k]?.flexDirection==='row' && (k!=='infoRow'||screen==='ProfileScreen'))set(k,{flexDirection:'column',alignItems:'flex-start',gap:4});
    }
    for(const k of ['reviewValue','infoValue','expandedValue','tableValue','receiptValue','receiptValueRed','receiptValuePremium','balanceDays'])set(k,{textAlign:'left',marginLeft:0});
    for(const k of ['actionContainer','buttonRow','modalActions','passwordSheetFooter','primaryCardFooter'])if(out[k])set(k,{flexDirection:'column',gap:8});
    // On stacked flex rows the former separator must not consume space.
    set('footerDivider',{width:'100%',height:1,marginHorizontal:0,marginVertical:4});
  }
  if(screen==='HomeScreen'){
    set('userName',{fontSize:20,lineHeight:28});set('greeting',{letterSpacing:0});set('bannerContentLeft',{flexShrink:1,minWidth:0});
    set('scheduleBody',{padding:14,gap:12});set('cardTitle',{fontSize:13,letterSpacing:0});set('statusBadge',{maxWidth:'100%'});
    set('statCard',{width:layout.narrow?96:110,paddingHorizontal:10,paddingVertical:12});set('statIconWrapper',{width:34,height:34,marginBottom:6});set('statsScroll',{marginBottom:16});
    set('moduleCard',{minHeight:92,padding:14});if(out.moduleCard)delete out.moduleCard.height;set('moduleText',{fontSize:13});set('actionContainer',{gap:8});set('btnPillPrimary',{backgroundColor:'#0F766E'});
  }
  if(screen==='LoginScreen'){
    set('containerInner',{paddingHorizontal:layout.gutter,maxWidth:460});set('header',{marginBottom:20});set('brandTitle',{fontSize:28});set('cardHeaderTitle',{fontSize:20,marginBottom:16,letterSpacing:0});set('signInButton',{backgroundColor:'#0F766E'});set('signInText',{color:'#FFFFFF',fontSize:15,letterSpacing:0});set('modalButton',{backgroundColor:'#0F766E'});set('modalButtonText',{color:'#FFFFFF'});set('otpInput',{fontSize:20,letterSpacing:layout.narrow?3:6});
  }
  if(screen==='MyPayrollScreen'){
    set('primaryCardTitle',{flexShrink:1,fontSize:14});set('statusBadge',{maxWidth:'100%'});set('statusText',{letterSpacing:0,fontSize:11});set('netPayValue',{fontSize:layout.narrow?24:30});if(out.netPayValue)delete out.netPayValue.lineHeight;set('primaryCardBody',{marginBottom:16});set('primaryCardHeader',{marginBottom:16});set('historyItem',{flexWrap:'wrap'});set('historyInfo',{minWidth:100,flex:1});set('historyAmountWrapper',{flexShrink:1});set('receiptSection',{padding:12});
  }
  if(screen==='NotificationsScreen'){set('titleRow',{flexDirection:'column',alignItems:'flex-start',gap:4});set('cardContent',{flex:1,minWidth:0});}
  if(screen==='ScheduleScreen'){set('dayContent',{padding:14});set('dayHeader',{paddingHorizontal:14,paddingVertical:12});set('infoText',{flexShrink:1});}
  if(screen==='ProfileScreen'){set('menuTextContainer',{minWidth:0,marginLeft:12});set('headerSection',{marginBottom:16});set('menuItem',{minHeight:64,paddingHorizontal:12});set('modalContent',{maxHeight:'90%'});}
  // Minimal shared visual system. Sizes are logical dp/sp; preserve system font scaling.
  const ink = colors?.textPrimary || '#FFFFFF';
  const muted = colors?.textSecondary || '#94A3B8';
  const surface = colors?.surface || '#0B132B';
  const border = colors?.border || '#334155';
  const accent = colors?.primary || '#5EEAD4';
  const tint = isLight ? '#E6F3F1' : '#163C3B';
  for (const [key,style] of Object.entries(out)) {
    if (typeof style.fontSize === 'number' && style.fontSize > 10) {
      const cap = /(?:netPay|statValue|summaryValue|brandTitle|amountLarge|totalValue|splash)/i.test(key) ? 24 : /(?:^title$|headerTitle|userName|modalTitle|detailModalTitle|schedModalTitle)/i.test(key) ? 19 : /title|heading/i.test(key) ? 15 : 14;
      style.fontSize = Math.min(style.fontSize,cap);
      if (typeof style.lineHeight === 'number') style.lineHeight = Math.max(style.fontSize+3,Math.min(style.lineHeight,Math.ceil(style.fontSize*1.5)));
      if (style.letterSpacing > .3 && !/otp/i.test(key)) style.letterSpacing = 0;
      if (style.textTransform === 'uppercase') delete style.textTransform;
      if (/Inter_18pt-Black/.test(style.fontFamily||'')) style.fontFamily='Inter_18pt-Bold';
    }
    // Retain native overlays and their stacking elevation; flatten only decorative surfaces.
    if (/card|banner|navigator|themeToggle|avatar|submitBtn|signInButton|editAvatarBtn/i.test(key) && !/overlay|badge/i.test(key)) {
      if ('shadowOpacity' in style) style.shadowOpacity=0;
      if ('elevation' in style) style.elevation=0;
    }
    if (/card|panel|navigator/i.test(key) && !/icon|text|title|value|label|badge/i.test(key) && typeof style.borderRadius==='number') style.borderRadius=Math.min(style.borderRadius,10);
  }
  for (const k of ['headerTitle','title']) set(k,{fontSize:18});
  for (const k of ['modalTitle','modalHeaderTitle','schedModalTitle']) set(k,{fontSize:16});
  for (const k of ['cardTitle','sectionTitle','menuTitle']) set(k,{fontSize:14,letterSpacing:0});
  for (const k of ['tab','tabButton','filterPill','typeChip','rangeButton']) set(k,{minHeight:44,paddingHorizontal:10,paddingVertical:8,borderRadius:6});
  for (const k of ['tabText','filterText','typeChipText','rangeButtonText']) set(k,{fontSize:12});
  for (const k of ['filterPillActive','typeChipActive','rangeButtonActive','activeTab']) set(k,{backgroundColor:tint,borderColor:accent});
  for (const k of ['filterTextActive','typeChipTextActive','rangeButtonTextActive','activeTabText']) set(k,{color:accent});
  for (const k of ['input','inputField','resetInput','firstLoginPasswordInput','secInput']) set(k,{fontSize:14,borderRadius:8});
  for (const k of ['submitBtn','signInButton','modalButton','modalBtnFill','btnPillPrimary']) set(k,{backgroundColor:'#0F766E',borderRadius:8,paddingVertical:12,minHeight:48});
  for (const k of ['submitBtnText','signInText','modalButtonText','modalBtnTextFill','btnPillPrimaryText']) set(k,{color:'#FFFFFF',fontSize:13,letterSpacing:0});
  for (const k of ['historyButton','balancesButton','btnPillOutline','modalBtnOutline']) set(k,{paddingVertical:10,borderRadius:8,marginBottom:8});
  for (const k of ['modalContent','modalContainer','modalCard','schedModal','calendarModalContent','notifModal','balancesModal']) set(k,{borderRadius:10,padding:14});
  if(screen==='HomeScreen') {
    set('scroll',{paddingTop:6,paddingBottom:20});set('heroHeaderRow',{marginBottom:0});set('userHeaderRow',{marginBottom:12});
    set('userName',{fontSize:19,lineHeight:25});set('notificationBtn',{borderRadius:8});
    set('liveBadgeContainer',{backgroundColor:'transparent',paddingHorizontal:0,paddingVertical:4});set('liveBadgeText',{color:muted,fontSize:11,letterSpacing:0});
    set('glassBanner',{backgroundColor:'transparent',borderWidth:0,padding:0,marginBottom:12});set('bannerContentLeft',{gap:4});set('bannerDateText',{fontSize:13});set('bannerTimeText',{fontSize:15});
    set('card',{marginBottom:12,borderRadius:10});set('cardHeader',{paddingHorizontal:14,paddingVertical:10});set('scheduleBody',{padding:14,gap:10});
    set('scheduleSubLabel',{fontSize:12,textTransform:'none'});set('scheduleDataText',{fontSize:14});set('emptyState',{paddingVertical:14,paddingHorizontal:14,alignItems:'flex-start'});set('emptyStateText',{fontSize:13});
    set('sectionHeader',{marginBottom:8,gap:6});set('sectionTitle',{fontSize:15});set('monthCycleInput',{minHeight:44,minWidth:0,paddingHorizontal:10,borderRadius:6});
    set('statsScroll',{flexDirection:'row',flexWrap:'wrap',gap:8,marginBottom:16});set('statCard',{width:undefined,flexGrow:1,flexBasis:layout.narrow?76:90,minWidth:0,padding:10,alignItems:'flex-start',borderRadius:8});set('statValue',{fontSize:20,marginBottom:2});set('statLabel',{fontSize:12,letterSpacing:0});
    set('modulesGrid',{flexDirection:'column',gap:0,borderWidth:1,borderColor:border,borderRadius:8,backgroundColor:surface,overflow:'hidden'});set('moduleCard',{flex:0,flexDirection:'row',alignItems:'center',justifyContent:'space-between',minHeight:48,borderRadius:0,borderWidth:0,borderBottomWidth:1,borderBottomColor:border,paddingHorizontal:12,paddingVertical:8});set('moduleText',{fontSize:13});
    set('recoveryNotice',{marginBottom:12,borderRadius:8});set('recoveryNoticeDescription',{fontSize:12,lineHeight:17});
  }
  if(screen==='RequestsScreen') {
    set('header',{paddingVertical:4,paddingHorizontal:layout.gutter});set('headerTitle',{fontSize:17,textAlign:'center'});set('container',{paddingTop:12,paddingBottom:24});set('label',{fontSize:13,marginTop:12,marginBottom:6});
    set('datePicker',{padding:10,borderRadius:8,minHeight:48});set('dateText',{fontSize:13});set('balancesButton',{marginBottom:0});set('historyButton',{marginBottom:0});set('reviewBox',{padding:12,borderRadius:8});
  }
  if(screen==='AttendanceHistoryScreen') {
    set('header',{paddingTop:4,paddingBottom:4});set('filterWrapper',{paddingVertical:0,marginBottom:8,borderBottomWidth:0});set('filterScroll',{paddingHorizontal:0,gap:6,flexWrap:'wrap'});set('scrollContent',{paddingTop:12});set('card',{padding:12,marginBottom:10});set('cardHeader',{marginBottom:8,paddingBottom:8,gap:6});set('dateText',{fontSize:13});set('cardBody',{gap:4,marginBottom:10});set('infoText',{fontSize:13});set('timeSection',{padding:10,flexWrap:'wrap',gap:8});set('timeCol',{flexGrow:1,flexBasis:layout.narrow?112:124,minWidth:0});set('timeDivider',{display:'none'});set('timeLabel',{fontSize:11,letterSpacing:0});set('badge',{borderRadius:5,maxWidth:'100%'});set('emptyState',{marginTop:24});
  }
  if(screen==='ScheduleScreen') {
    set('scroll',{paddingTop:8,paddingBottom:20});set('header',{marginBottom:10});set('weekNavigator',{borderRadius:8,marginBottom:4,paddingVertical:2});set('dayCard',{marginBottom:10,borderRadius:8});set('dayHeader',{paddingHorizontal:12,paddingVertical:8});set('dayContent',{padding:12});set('detailsGrid',{gap:4});set('courseText',{fontSize:13});set('infoText',{fontSize:12});set('seeMoreButton',{minHeight:44,paddingVertical:8});set('statusBadge',{borderRadius:5});
  }
  if(screen==='CalendarScreen') {
    set('scroll',{paddingTop:8,paddingBottom:20});set('header',{marginBottom:10});set('buttonRow',{gap:8,marginBottom:10});set('actionButton',{borderRadius:8,minHeight:44,paddingVertical:8,paddingHorizontal:8});set('actionButtonText',{fontSize:12,color:ink});set('holidayButton',{borderColor:border,backgroundColor:surface});set('card',{borderRadius:8,padding:8});
  }
  if(screen==='ProfileScreen') {
    set('scroll',{paddingTop:6,paddingBottom:20});set('topBar',{justifyContent:'space-between',alignItems:'center',marginBottom:6});set('themeToggle',{borderRadius:8});set('headerSection',{marginBottom:16});set('avatarContainer',{marginBottom:8});set('avatar',{width:72,height:72,borderRadius:36});set('avatarImage',{width:72,height:72,borderRadius:36});set('uploadOverlay',{borderRadius:36});set('editAvatarBtn',{padding:7,borderRadius:16});set('userName',{fontSize:18,textAlign:'center',marginBottom:4});set('userEmail',{fontSize:13,marginBottom:8,textAlign:'center'});set('expiryBadge',{flexWrap:'wrap',maxWidth:'100%',borderRadius:6,padding:8});set('expiryText',{flexShrink:1,fontSize:12});
    set('menuSection',{marginBottom:16});set('menuItem',{minHeight:54,paddingVertical:10,paddingHorizontal:12});set('iconBox',{width:30,height:30,borderRadius:6,backgroundColor:'transparent'});set('menuTextContainer',{marginLeft:8});set('divider',{marginLeft:50});set('logoutBtn',{backgroundColor:'#0F172A',borderRadius:8,minHeight:48,paddingVertical:10});set('logoutText',{fontSize:13,color:'#FFFFFF'});set('modalHeaderRow',{marginBottom:12,flexWrap:'nowrap'});set('inputField',{marginBottom:12,padding:12});set('modalActions',{marginTop:4,gap:8});set('modalBtnOutline',{flex:layout.narrow?0:1});set('modalBtnFill',{flex:layout.narrow?0:1});
  }
  if(screen==='MyPayrollScreen') {set('netPayValue',{fontSize:24});set('primaryCardHeader',{marginBottom:8});set('primaryCardBody',{marginBottom:10});set('historyItem',{paddingVertical:10});}
  return out;
}
