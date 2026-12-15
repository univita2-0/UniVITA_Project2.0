import { themeColors, design } from '../context/ThemeContext';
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
export function mobilePalette(original, isLight) {
  return original || (isLight ? themeColors.light : themeColors.dark);
}
// Translate the legacy presentation colors only. Status meanings and application data are unchanged.
export function presentationColor(value, colors, property='color') {
  if(typeof value !== 'string' || !colors) return value;
  const c=value.toUpperCase();
  const bg=/background|fill|selectedColor/i.test(property), border=/border|divider/i.test(property);
  // The brand accent is decorative; use a contrast-safe accent for readable text.
  if (!bg && !border && ['#0D9488','#14B8A6','#00897B'].includes(c)) return colors.primary;
  // Values already supplied by the selected semantic palette must not be reinterpreted.
  if (Object.values(colors).some(v=>typeof v==='string' && v.toUpperCase()===c)) return value;
  if (['#FFFFFF','#FFF','WHITE'].includes(c)) return bg?colors.surface:value;
  if (['#F8FAFC','#F9FAFB','#F4F8F7','#020817','#060913'].includes(c)) return bg?colors.background:border?colors.border:colors.textPrimary;
  if (['#0B132B','#0F172A','#111827','#071E22','#102D32'].includes(c)) return bg?colors.surface:border?colors.border:colors.textPrimary;
  if (['#F1F5F9','#E5E7EB','#E2E8F0','#1E293B','#334155','#CBD5E1','#173B40'].includes(c)) return bg?colors.secondarySurface:border?colors.border:colors.textSecondary;
  if (['#94A3B8','#64748B','#475569','#6B7280'].includes(c)) return bg?colors.disabled:border?colors.border:colors.textSecondary;
  if (['#E0F2F1','#E6F3F1','#F0FDFA','#CCFBF1','#163C3B','#123A3A'].includes(c)) return bg?colors.selection:border?colors.border:colors.primary;
  if (['#0D9488','#00897B','#0F766E','#2DD4BF','#5EEAD4','#14B8A6'].includes(c)) return bg?colors.attendanceButton:colors.primary;
  if (['#DC2626','#EF4444','#F87171','#B91C1C','#991B1B','#FDA4AF'].includes(c)) return bg?value:colors.danger;
  if (['#059669','#047857','#34D399','#10B981'].includes(c)) return bg?value:colors.success;
  if (['#B45309','#D97706','#FBBF24','#92400E'].includes(c)) return bg?value:colors.warning;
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
  const tint = colors?.selection || (isLight ? '#F0FDFA' : '#134E4A');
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
  // Premium enterprise semantic layer. The original sizing safeguards above remain in effect.
  const c=colors || (isLight ? themeColors.light : themeColors.dark);
  for (const [key,style] of Object.entries(out)) {
    for (const prop of ['color','backgroundColor','borderColor','borderTopColor','borderBottomColor','borderLeftColor','borderRightColor']) {
      if (style[prop] !== undefined) style[prop]=presentationColor(style[prop],c,prop);
    }
    if (typeof style.fontSize==='number' && style.fontSize>=11) {
      const title=/^(title|headerTitle|userName|detailModalTitle)$/.test(key);
      const small=/badge|caption|timestamp|dateText|meta|statusText|footerLabel|hint|helper|subtitle/i.test(key);
      if (title) style.fontSize=20;
      else if (!/otp|amount|netPay|statValue|brandTitle|summaryValue|splash/i.test(key)) style.fontSize=Math.max(small?12:13,style.fontSize);
      if(typeof style.lineHeight==='number')style.lineHeight=Math.max(style.fontSize+3,style.lineHeight);
    }
  }
  const panel={backgroundColor:c.surface,borderColor:c.border,borderWidth:1,borderRadius:design.radius.card};
  const action={backgroundColor:c.buttonBg,borderRadius:design.radius.control,minHeight:52,paddingVertical:12,justifyContent:'center'};
  const raised={shadowColor:c.shadow,shadowOffset:{width:0,height:3},shadowOpacity:c.shadowOpacity,shadowRadius:9,elevation:2};
  for(const k of ['safeArea','loadingContainer'])set(k,{backgroundColor:c.background});
  for(const k of ['scroll','scrollContent','containerInner'])if(out[k])set(k,{paddingTop:layout.short?8:16});
  for(const k of ['card','dayCard','menuCard','primaryCard','detailsGroupCard','reviewBox','receiptSection','balanceCard'])if(out[k])set(k,{...panel,padding:out[k].padding===undefined?undefined:Math.max(12,out[k].padding)});
  for(const k of ['modalContent','modalContainer','modalCard','schedModal','calendarModalContent','notifModal','balancesModal','detailModalContainer'])set(k,{...panel,borderRadius:design.radius.sheet,maxHeight:layout.short?'98%':'92%'});
  for(const k of ['modalOverlay'])set(k,{backgroundColor:c.overlay});
  for(const k of ['submitBtn','signInButton','modalButton','modalBtnFill','btnPillPrimary','detailCloseBtn'])set(k,action);
  for(const k of ['submitBtnText','signInText','modalButtonText','modalBtnTextFill','btnPillPrimaryText'])set(k,{color:c.buttonText,fontSize:14});
  for(const k of ['inputWrapper','inputField','resetInput','firstLoginPasswordRow','secInput','textArea','datePicker'])set(k,{backgroundColor:c.input,borderColor:c.border,borderRadius:design.radius.control});
  for(const k of ['inputLabel','label','sectionHeader'])if(out[k]?.fontSize)set(k,{fontSize:13,color:c.textPrimary,letterSpacing:0});
  for(const k of ['typeChip','rangeButton','filterPill','tab','tabButton'])set(k,{borderRadius:8,minHeight:44});
  for(const k of ['filterPillActive','typeChipActive','rangeButtonActive','activeTab'])set(k,{backgroundColor:c.selection,borderColor:c.primary});
  for(const k of ['filterTextActive','typeChipTextActive','rangeButtonTextActive','activeTabText'])set(k,{color:c.primary});
  for(const k of ['cardTitle','sectionTitle','sectionHeading','menuTitle'])set(k,{fontSize:15,letterSpacing:0});
  if(screen==='HomeScreen') {
    set('userName',{fontSize:22,lineHeight:29});set('heroHeaderRow',{marginTop:4});set('userHeaderRow',{marginBottom:16});
    set('glassBanner',{backgroundColor:c.secondarySurface,borderWidth:0,borderRadius:12,padding:12,marginBottom:12});
    set('bannerTimeText',{fontSize:20,color:c.textPrimary,fontVariant:['tabular-nums']});
    set('card',{...panel,padding:undefined,marginBottom:14});set('cardHeader',{paddingHorizontal:16,paddingVertical:12});
    set('scheduleBody',{padding:16,gap:12});set('scheduleDataText',{fontSize:15,lineHeight:21});set('scheduleSubLabel',{fontSize:12,color:c.textSecondary});
    set('statsScroll',{gap:0,backgroundColor:c.surface,borderRadius:12,borderColor:c.border,borderWidth:1,overflow:'hidden'});set('statCard',{backgroundColor:'transparent',borderRadius:0,borderWidth:0,padding:12});
    set('statValue',{fontSize:23,fontVariant:['tabular-nums']});set('moduleCard',{backgroundColor:'transparent'});set('modulesGrid',{borderRadius:12});
  }
  if(screen==='LoginScreen') {
    set('containerInner',{maxWidth:460,paddingHorizontal:layout.gutter,paddingTop:8});set('header',{alignItems:'flex-start',marginBottom:24});
    set('brandTitle',{fontSize:34,textAlign:'left',letterSpacing:-1});set('brandSubtitle',{textAlign:'left',color:c.textSecondary,fontSize:14});set('headerDivider',{width:44,height:3,backgroundColor:c.primary,marginTop:12,borderRadius:2});
    set('card',{...panel,...raised,padding:layout.narrow?16:24});set('cardHeaderTitle',{textAlign:'left',fontSize:23,color:c.textPrimary,marginBottom:20});
    set('input',{color:c.textPrimary,fontSize:15});set('inputLabel',{color:c.textPrimary});set('inputGroup',{marginBottom:16});
    set('inputWrapper',{backgroundColor:c.background});set('forgotText',{color:c.primary});set('checkboxRow',{minHeight:48});set('rowBetween',{gap:8,marginBottom:16});
    set('otpInput',{backgroundColor:c.background,color:c.textPrimary,borderColor:c.border});set('firstLoginPasswordInput',{color:c.textPrimary});set('resetInput',{color:c.textPrimary,backgroundColor:c.background});
    set('modalTitle',{textAlign:'left',fontSize:20,color:c.textPrimary});set('modalSubtitle',{textAlign:'left',color:c.textSecondary,fontSize:14,lineHeight:21});set('firstLoginHelp',{color:c.textSecondary});set('firstLoginError',{color:c.danger});set('resendLink',{color:c.primary});set('cancelText',{color:c.textSecondary});set('toastText',{color:c.white});
    set('buttonDisabled',{backgroundColor:c.disabled,opacity:0.65});
  }
  if(screen==='RequestsScreen') {set('container',{paddingTop:16,paddingBottom:32});set('label',{fontSize:14,marginTop:16,marginBottom:8});set('reviewBox',{...panel,padding:16});set('historyButton',{backgroundColor:c.selection,borderColor:c.border});set('historyButtonText',{color:c.primary});set('balancesButton',{backgroundColor:c.secondarySurface,borderColor:c.border});set('balancesButtonText',{color:c.textPrimary});}
  if(screen==='MyPayrollScreen') {
    set('primaryCard',{backgroundColor:c.hero,borderColor:c.heroLine,borderRadius:20,padding:layout.narrow?16:20,...raised,marginBottom:24});
    set('primaryCardHeader',{marginBottom:20,alignItems:'flex-start'});set('primaryCardTitle',{color:c.heroInk,fontSize:14});set('primaryCardBody',{alignItems:'flex-start',marginBottom:24});
    set('netPayLabel',{color:c.heroMuted,fontSize:13});set('netPayValue',{color:c.heroInk,fontSize:layout.narrow?25:32,fontVariant:['tabular-nums'],letterSpacing:-0.6});
    set('primaryCardFooter',{backgroundColor:'transparent',borderWidth:0,borderTopWidth:1,borderColor:c.heroLine,borderRadius:0,paddingHorizontal:0,paddingVertical:16});set('footerItem',{alignItems:'flex-start'});set('footerDivider',{backgroundColor:c.heroLine});set('footerLabel',{color:c.heroMuted});set('footerValue',{color:c.heroInk,fontSize:15,fontVariant:['tabular-nums']});
    set('statusBadge',{backgroundColor:'#334155',borderColor:c.heroLine,borderRadius:6});set('statusText',{color:c.heroInk,fontSize:12});set('viewDetailsBtn',{backgroundColor:c.heroInk,borderRadius:10,minHeight:48,borderWidth:0});set('viewDetailsBtnText',{color:c.hero,fontSize:14});
    set('historyItem',{backgroundColor:c.surface,borderBottomColor:c.border,borderRadius:0});set('historyAmount',{fontVariant:['tabular-nums'],fontSize:15});set('receiptSection',{backgroundColor:c.surface,borderWidth:0,borderBottomWidth:1,borderRadius:0,padding:12});
    for(const k of ['receiptValue','receiptValueRed','receiptValuePremium'])set(k,{fontVariant:['tabular-nums']});set('netPayHighlight',{backgroundColor:c.hero,borderRadius:12});set('netPayHighlightLabel',{color:c.heroMuted});set('netPayHighlightValue',{color:c.heroInk,fontSize:26,fontVariant:['tabular-nums']});
  }
  if(screen==='ScheduleScreen'){set('dayCard',{backgroundColor:c.surface,borderRadius:12,marginBottom:12});set('dayHeader',{backgroundColor:c.secondarySurface,borderBottomWidth:0});set('dayName',{fontSize:15});set('dayDate',{fontSize:18,color:c.primary,fontVariant:['tabular-nums']});set('courseText',{fontSize:15,lineHeight:21});set('seeMoreButton',{backgroundColor:'transparent',alignSelf:'flex-start',paddingHorizontal:0});set('seeMoreText',{color:c.primary});}
  if(screen==='CalendarScreen'){set('card',{...panel,padding:10});set('title',{fontSize:22});set('actionButton',{backgroundColor:c.secondarySurface,borderWidth:0});set('actionButtonText',{color:c.textPrimary,fontSize:13});}
  if(screen==='NotificationsScreen'){set('card',{backgroundColor:c.surface,borderWidth:0,borderBottomWidth:1,borderColor:c.border,borderRadius:0,marginBottom:0,padding:14});set('iconBox',{width:32,height:32,borderRadius:8,marginRight:10,backgroundColor:c.secondarySurface});set('titleText',{fontSize:15});set('titleRow',{flexDirection:'column',alignItems:'flex-start'});}
  if(screen==='ProfileScreen'){set('topBar',{marginBottom:14});set('headerSection',{...panel,padding:16,alignItems:'center',marginBottom:24});set('avatar',{backgroundColor:c.hero,width:76,height:76,borderRadius:38});set('avatarImage',{width:76,height:76,borderRadius:38});set('userName',{fontSize:21});set('menuSection',{marginBottom:20});set('menuCard',{...panel,overflow:'hidden'});set('menuItem',{minHeight:56,paddingHorizontal:14});set('logoutBtn',{backgroundColor:c.surface,borderWidth:1,borderColor:c.border,borderRadius:10});set('logoutText',{color:c.danger,fontSize:14});}
  if(/HistoryScreen$/.test(screen)){set('card',{...panel,padding:16,marginBottom:10});set('cardHeader',{marginBottom:10,borderBottomColor:c.border});set('timeSection',{backgroundColor:c.secondarySurface,borderWidth:0,borderRadius:10});}
  if(screen==='LeaveBalancesScreen'){set('balanceCard',{...panel,padding:16});}
  if(/HistoryScreen$/.test(screen)) {
    set('historyCard',{...panel,marginBottom:12,padding:16});set('statusBadge',{borderRadius:6,paddingVertical:5,paddingHorizontal:8});
    set('cardHeader',{alignItems:'center',gap:8});set('eyeBtn',{minWidth:48,minHeight:48});set('reason',{lineHeight:21,fontSize:14});set('dateRangeContainer',{minHeight:48,backgroundColor:c.secondarySurface,borderRadius:10});
    set('attachmentBadge',{backgroundColor:c.secondarySurface,borderRadius:8});
  }
  if(screen==='LeaveBalancesScreen'){set('heroHeader',{alignItems:'flex-start',marginTop:0,marginBottom:20});set('remaining',{fontSize:18,fontVariant:['tabular-nums']});set('cardLeft',{marginRight:12});set('noteBox',{backgroundColor:c.secondarySurface,borderColor:c.border,borderRadius:12});set('noteText',{color:c.textSecondary,textAlign:'left'});}
  if(screen==='SecurityScreen'){set('formCard',{...panel,padding:16});set('checklistContainer',{backgroundColor:c.secondarySurface,borderRadius:10,padding:12});set('btn',action);set('btnText',{color:c.buttonText});}
  if(screen==='ChatScreen'){set('chatHeaderTitle',{fontSize:20});set('roomItem',{minHeight:64,paddingVertical:12});set('messageBubble',{borderRadius:14});set('sentBubble',{backgroundColor:c.buttonBg});set('receivedBubble',{backgroundColor:c.surface});set('chatInput',{borderRadius:12,minHeight:48});set('sendBtn',{backgroundColor:c.buttonBg,minHeight:48,minWidth:48});set('sendBtnDisabled',{backgroundColor:c.disabled});set('createBtn',action);set('searchBar',{minHeight:48,height:undefined,borderRadius:12});set('newGroupBtn',{backgroundColor:c.buttonBg,width:48,height:48});}
  if(screen==='AlertsScreen'){set('alertCard',{...panel,borderLeftWidth:3,padding:14});set('alertTitle',{fontSize:15});set('alertMessage',{lineHeight:21,fontSize:14});set('markAllBtn',{minHeight:48});}
  if(screen==='HelpAndTermsScreen'){set('faqCard',{backgroundColor:c.surface,borderRadius:10,borderColor:c.border});set('faqHeader',{minHeight:48});set('tabButtonActive',{backgroundColor:c.selection,borderColor:c.primary});set('tabTextActive',{color:c.primary});}
  // Navy Slate: enforce root surfaces and reduce typography weight on ordinary text.
  for (const k of ['safeArea','loadingContainer']) set(k,{backgroundColor:c.background});
  if(out.container?.flex===1) set('container',{backgroundColor:c.background});
  for(const [key,style] of Object.entries(out)) {
    if(typeof style.fontSize!=='number') continue;
    const numerical=/netPayValue|statValue|summaryValue|amountLarge|brandTitle|otpInput|splash/i.test(key);
    const heading=/title|heading|userName/i.test(key);
    const control=/buttonText|btnText|submitBtnText|signInText|actionText/i.test(key);
    if(!numerical && !/brand/i.test(key)) {
      if(/Inter_18pt-(Bold|Black|SemiBold)/.test(style.fontFamily||'')) style.fontFamily=(heading||control)?'Inter_18pt-Medium':'Inter_18pt-Regular';
      if(style.fontWeight==='bold'||Number(style.fontWeight)>=700) style.fontWeight=heading||control?'500':'400';
    }
    if(style.fontSize>=11 && !numerical && !/otp/i.test(key)) style.fontSize=Math.min(heading?22:15,Math.max(style.fontSize,12));
    if(typeof style.lineHeight==='number')style.lineHeight=Math.max(style.fontSize+3,style.lineHeight);
  }
  for(const k of ['input','inputField','resetInput','secInput'])set(k,{color:c.textPrimary,borderColor:c.border,borderRadius:10,minHeight:48});
  for(const k of ['submitBtn','signInButton','modalButton','modalBtnFill','detailCloseBtn'])set(k,{backgroundColor:c.buttonBg,minHeight:48,borderRadius:10});
  for(const k of ['submitBtnText','signInText','modalButtonText','modalBtnTextFill','detailCloseBtnText'])set(k,{color:c.buttonText,fontSize:14,fontFamily:'Inter_18pt-Medium'});
  if(screen==='HomeScreen') {
    set('glassBanner',{backgroundColor:'transparent',borderRadius:0,borderWidth:0,paddingHorizontal:16,paddingVertical:18,marginBottom:0,shadowOpacity:0,elevation:0,flexDirection:'column',alignItems:'flex-start',gap:4});
    set('bannerDateText',{color:c.heroMuted,fontSize:13,fontFamily:'Inter_18pt-Regular'});
    set('bannerTimeText',{color:c.heroInk,fontSize:layout.narrow?26:32,lineHeight:layout.narrow?34:40,fontFamily:'Inter_18pt-Medium',fontVariant:['tabular-nums']});
    set('cardHeader',{paddingVertical:10});set('scheduleBody',{gap:10,padding:14});
    set('scheduleDataText',{fontFamily:'Inter_18pt-Medium',fontSize:14});
    set('btnPillPrimary',{backgroundColor:c.attendanceButton,borderRadius:10,minHeight:50});
    set('btnPillPrimaryText',{color:c.white,fontFamily:'Inter_18pt-Medium'});
    set('btnDisabled',{backgroundColor:c.disabled});
    set('statValue',{fontSize:22,fontFamily:'Inter_18pt-Medium'});set('statLabel',{fontSize:12,fontFamily:'Inter_18pt-Regular'});
    set('moduleCard',{minHeight:48,borderBottomWidth:1,borderBottomColor:c.border});
    set('notificationBadge',{backgroundColor:'#B4232C'});set('notificationBadgeText',{color:c.white});
    set('shiftBadge',{backgroundColor:c.attendanceButton});set('shiftBadgeText',{color:c.white});
  }
  if(screen==='LoginScreen') {
    set('header',{alignItems:'flex-start',marginBottom:28});
    set('card',{backgroundColor:'transparent',borderWidth:0,padding:0,shadowOpacity:0,elevation:0});
    set('cardHeaderTitle',{fontSize:24,fontFamily:'Inter_18pt-Medium',marginBottom:20,letterSpacing:0});
    set('inputWrapper',{backgroundColor:c.surface,borderColor:c.border});set('checkboxLabel',{color:c.textSecondary});set('timerText',{color:c.textSecondary});
    set('firstLoginPasswordRow',{backgroundColor:c.input,borderColor:c.border});
    set('input',{backgroundColor:'transparent',color:c.textPrimary});
  }
  if(screen==='MyPayrollScreen') {
    set('netPayValue',{fontFamily:'Inter_18pt-Medium',fontSize:layout.narrow?26:32,color:c.heroInk});
    set('primaryCard',{borderRadius:18,marginBottom:20});set('primaryCardHeader',{marginBottom:16});set('primaryCardBody',{marginBottom:20});
    set('statusBadge',{backgroundColor:'#334155'});set('statusText',{color:c.heroInk});
  }
  if(screen==='ProfileScreen') {
    set('headerSection',{backgroundColor:'transparent',borderWidth:0,paddingHorizontal:0,paddingVertical:8});
    set('menuCard',{borderRadius:12});set('menuItem',{minHeight:52});set('menuTitle',{fontFamily:'Inter_18pt-Medium'});
  }
  if(screen==='NotificationsScreen')set('card',{padding:14,borderRadius:0,borderBottomWidth:1,marginBottom:0});
  if(screen==='ScheduleScreen') {
    set('scroll',{paddingTop:10,paddingBottom:20});
    set('header',{justifyContent:'space-between',marginTop:0,marginBottom:8,flexWrap:'wrap',gap:6});
    set('weekNavigator',{marginBottom:12,paddingHorizontal:4,paddingVertical:0,shadowOpacity:0,elevation:0});
    set('weekRangeText',{fontSize:14,textAlign:'center'});
    set('dayHeader',{backgroundColor:c.secondarySurface});
    set('scheduleItem',{gap:8});set('statusBadge',{marginTop:2});
    set('seeMoreButton',{flexDirection:'row',alignItems:'center',justifyContent:'center',gap:4,alignSelf:'auto',backgroundColor:'transparent',borderWidth:0,paddingHorizontal:8,paddingVertical:6,minHeight:48,marginTop:0});
    set('seeMoreText',{fontSize:13,fontFamily:'Inter_18pt-Medium'});
    set('modalScrollBody',{gap:12,paddingVertical:12});set('modalScheduleItem',{gap:8,paddingBottom:12});
  }
  if(screen==='ProfileScreen') {
    set('scroll',{paddingTop:6,paddingBottom:24});
    set('headerSection',{paddingTop:6,paddingBottom:0,marginBottom:18});
    set('avatarContainer',{marginBottom:12});
    set('avatar',{width:100,height:100,borderRadius:50,shadowOpacity:0,elevation:0});
    set('avatarImage',{width:100,height:100,borderRadius:50});set('uploadOverlay',{borderRadius:50});
    set('editAvatarBtn',{width:44,height:44,borderRadius:22,alignItems:'center',justifyContent:'center',padding:0});
    set('userName',{fontSize:20,marginBottom:4,fontFamily:'Inter_18pt-Medium'});set('userEmail',{fontSize:13,marginBottom:10});
    set('expiryBadge',{paddingHorizontal:10,paddingVertical:6,gap:5});set('expiryText',{fontSize:11,lineHeight:16,fontFamily:'Inter_18pt-Regular'});
    set('menuSection',{marginBottom:16});set('sectionHeader',{marginBottom:8,letterSpacing:0,fontSize:14,fontFamily:'Inter_18pt-Medium'});
    set('menuItem',{minHeight:52,paddingVertical:10});set('menuTitle',{fontSize:14});set('logoutBtn',{marginBottom:8});
  }
  if(screen==='RequestsScreen') {
    set('rangeToggle',{gap:8,marginBottom:6});set('datePicker',{marginBottom:8});set('label',{marginTop:12,marginBottom:8});
    set('historyButton',{borderRadius:10,minHeight:48,paddingVertical:10});set('balancesButton',{borderRadius:10,minHeight:48,paddingVertical:10});
  }
  if(/^(Leave|Correction|Appeal|Overtime)HistoryScreen$/.test(screen)) {
    set('filterNavigator',{backgroundColor:c.surface,shadowOpacity:0,shadowRadius:0,elevation:0,paddingVertical:0,paddingHorizontal:4,flexWrap:'nowrap',gap:4,borderRadius:10});
    set('dateRangeContainer',{flex:1,minWidth:0,justifyContent:'center',minHeight:48,backgroundColor:'transparent',borderWidth:0,borderRadius:0,shadowOpacity:0,elevation:0,paddingHorizontal:0});
    set('dateRangeText',{fontSize:14,fontFamily:'Inter_18pt-Medium',textAlign:'center'});
    set('activeTab',{shadowOpacity:0,shadowRadius:0,elevation:0});
  }
  return out;
}
