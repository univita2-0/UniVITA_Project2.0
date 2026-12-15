import { mobileFetch } from './MobileSecurity';
import { useMobileLayout, responsiveMobileStyles, mobilePalette } from './MobileLayout';
// src/screens/CalendarScreen.js
import React, { useState, useEffect, useCallback, useContext } from 'react';
import {
  View, Text, StyleSheet, ScrollView, RefreshControl,
  Modal, TouchableOpacity, StatusBar, ActivityIndicator
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { MapPin, Clock, Calendar as CalendarIcon, X, ChevronUp, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react-native';
import { API_URL } from './api';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ThemeContext, themeColors } from '../context/ThemeContext';

const getPHDateString = (date = new Date()) => date.toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
const agendaDate = date => new Date(date+'T12:00:00Z');
const agendaFormat = (date, options) => agendaDate(date).toLocaleDateString('en-PH',{...options,timeZone:'UTC'});
const weekStart = date => { const d=agendaDate(date); d.setUTCDate(d.getUTCDate()-d.getUTCDay()); return d.toISOString().slice(0,10); };
const weekLabel = date => { const start=agendaDate(date);const end=new Date(start);end.setUTCDate(end.getUTCDate()+6);const crossesYear=start.getUTCFullYear()!==end.getUTCFullYear();const options={month:'short',day:'numeric',...(crossesYear?{year:'numeric'}:{})};return `${agendaFormat(date,options)} – ${agendaFormat(end.toISOString().slice(0,10),options)}`; };
// Only existing institutional events and generated reference holidays are presented.
export function buildCalendarAgenda(events, holidays, from, filter='all') {
  const entries=[...(filter==='holidays'?[]:events.map(item=>({item,kind:'event',date:String(item.date||'').slice(0,10)}))), ...(filter==='events'?[]:holidays.map(item=>({item,kind:'holiday',date:item.date})))];
  const grouped=new Map();
  entries.filter(e=>/^\d{4}-\d{2}-\d{2}$/.test(e.date)&&e.date>=from&&e.date.slice(0,4)===from.slice(0,4)).sort((a,b)=>a.date.localeCompare(b.date)||String(a.item.start_time||'').localeCompare(String(b.item.start_time||''))).forEach(entry=>{
    if(!grouped.has(entry.date))grouped.set(entry.date,[]);
    grouped.get(entry.date).push(entry);
  });
  return Array.from(grouped,([date,items])=>({date,items,week:weekStart(date),month:date.slice(0,7)}));
}

// UTC date arithmetic avoids shifting Philippine calendar dates across time zones.
export function buildMonthGrid(monthDate) {
  const first = agendaDate(monthDate.slice(0, 7) + '-01');
  const last = new Date(first);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  const leading = first.getUTCDay();
  const count = Math.ceil((leading + last.getUTCDate()) / 7) * 7;
  return Array.from({ length: count }, (_, index) => {
    const day = new Date(first);
    day.setUTCDate(1 - leading + index);
    const dateString = day.toISOString().slice(0, 10);
    return { dateString, day: day.getUTCDate(), inMonth: dateString.slice(0, 7) === monthDate.slice(0, 7) };
  });
}

export default function CalendarScreen() {
  const { isDark } = useContext(ThemeContext);
  const colors = mobilePalette(isDark ? themeColors.dark : themeColors.light, !isDark);
  const isLight = !isDark;
  
  // Use React.useMemo to safely generate dynamic styles 
  const layout = useMobileLayout();
  const styles = React.useMemo(() => getDynamicStyles(colors, isLight, layout), [colors, isLight, layout]);

  const [events, setEvents] = useState([]);
  const [holidays, setHolidays] = useState([]);
  const [loading,setLoading]=useState(true);
  const loadSequence=React.useRef(0);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [visibleYear, setVisibleYear] = useState(Number(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' }).slice(0,4)));
  const [displayDate, setDisplayDate] = useState(getPHDateString());
  const [visibleMonth, setVisibleMonth] = useState(getPHDateString());
  
  const [showMonth,setShowMonth]=useState(true);
  const agendaScroll = React.useRef(null);
  const monthDays = React.useMemo(() => buildMonthGrid(visibleMonth), [visibleMonth]);
  const toggleMonth = () => {
    // Keep the selected date, filters and event data; reopen at the top of the agenda.
    if (!showMonth) agendaScroll.current?.scrollTo({ y: 0, animated: false });
    setShowMonth(v => !v);
  };
  const [agendaFilter,setAgendaFilter]=useState('all');
  const [detail,setDetail]=useState(null);

  const todayStr = getPHDateString();
  const leaveCategories = ['Sick Leave', 'Vacation', 'Emergency', 'Other', 'Leave'];

  const getPHHolidays = (year) => [
    { id: `ph-${year}-1`, title: "New Year's Day", date: `${year}-01-01`, type: 'Holiday' },
    { id: `ph-${year}-2`, title: "Araw ng Kagitingan", date: `${year}-04-09`, type: 'Holiday' },
    { id: `ph-${year}-3`, title: "Labor Day", date: `${year}-05-01`, type: 'Holiday' },
    { id: `ph-${year}-4`, title: "Independence Day", date: `${year}-06-12`, type: 'Holiday' },
    { id: `ph-${year}-5`, title: "Ninoy Aquino Day", date: `${year}-08-21`, type: 'Holiday' },
    { id: `ph-${year}-6`, title: "National Heroes Day", date: `${year}-08-${31 - ((new Date(Date.UTC(year,7,31)).getUTCDay()+6)%7)}`, type: 'Holiday' },
    { id: `ph-${year}-7`, title: "All Saints Day", date: `${year}-11-01`, type: 'Holiday' },
    { id: `ph-${year}-8`, title: "Bonifacio Day", date: `${year}-11-30`, type: 'Holiday' },
    { id: `ph-${year}-9`, title: "Immaculate Conception", date: `${year}-12-08`, type: 'Holiday' },
    { id: `ph-${year}-10`, title: "Christmas Day", date: `${year}-12-25`, type: 'Holiday' },
    { id: `ph-${year}-11`, title: "Rizal Day", date: `${year}-12-30`, type: 'Holiday' },
  ];

  const loadData = useCallback(async () => {
    const sequence=++loadSequence.current;
    setLoading(true);
    try {
      const token = await AsyncStorage.getItem('auth_token');
      if (!token) throw new Error('Not signed in');
      const response = await mobileFetch(`${API_URL}/events`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } });
      if (!response.ok) throw new Error(`Events service returned HTTP ${response.status}`);
      const eventData = await response.json();
      if(sequence!==loadSequence.current) return;
      const phHolidays = getPHHolidays(visibleYear);
      setLoadError('');

      if (!Array.isArray(eventData)) throw new Error('Invalid events response');
      const leaveTypes = leaveCategories.map(c => c.toLowerCase());
      const cleanEvents = eventData.filter(e =>
        e && typeof e.date === 'string' &&
        !leaveTypes.includes(String(e.type || '').toLowerCase()) &&
        !String(e.title || '').startsWith('LEAVE:') &&
        (e.type !== 'Holiday' || !String(e.id || '').startsWith('ph-'))
      );
      setEvents(cleanEvents.sort((a,b) => String(a.date).localeCompare(String(b.date))));

      const cleanHolidays = phHolidays.filter(h=>!cleanEvents.some(e=>String(e.type).toLowerCase()==='holiday' && e.date.slice(0,10)===h.date && String(e.title).toLowerCase()===h.title.toLowerCase()));
      // Upcoming lists filter by date; the calendar itself retains historical events.
      setHolidays(cleanHolidays);

    } catch (error) {
      if(sequence!==loadSequence.current) return;
      console.warn('Calendar load failed:', error);
      setLoadError('Unable to load calendar events. Tap Retry to try again.');
    } finally {
      if(sequence===loadSequence.current) setLoading(false);
    }
  }, [todayStr, visibleYear]);

  useEffect(() => { loadData(); }, [loadData]);

  const onRefresh = async () => {
    setRefreshing(true);
    await loadData();
    setRefreshing(false);
  };

  const selectMonth = (date) => {
    const month=date.slice(0,7);
    setVisibleYear(Number(month.slice(0,4)));
    setVisibleMonth(prev=>prev.slice(0,7)===month?prev:month+'-01');
    setDisplayDate(prev=>prev.slice(0,7)===month?prev:todayStr.slice(0,7)===month?todayStr:month+'-01');
  };
  const onDayPress = (day) => {
    const date=day.dateString;
    if(date.slice(0,7)!==visibleMonth.slice(0,7))selectMonth(date);
    setDisplayDate(date);
  };
  const changeMonth = offset => {
    const date=agendaDate(visibleMonth.slice(0,7)+'-01');
    date.setUTCMonth(date.getUTCMonth()+offset);
    selectMonth(date.toISOString().slice(0,10));
  };
  const agenda=React.useMemo(()=>buildCalendarAgenda(events,holidays,displayDate,agendaFilter),[events,holidays,displayDate,agendaFilter]);
  const selectedHasItems=agenda.some(group=>group.date===displayDate);
  const calendarMarks=React.useMemo(()=>{
    const marks={};
    const add=(date,key,color)=>{
      if(!marks[date])marks[date]={dots:[]};
      if(!marks[date].dots.some(dot=>dot.key===key))marks[date].dots.push({key,color,selectedDotColor:colors.buttonText});
    };
    events.forEach(e=>add(e.date.slice(0,10),'event',colors.primary));
    holidays.forEach(h=>add(h.date,'holiday',colors.danger));
    marks[displayDate]={...(marks[displayDate]||{}),selected:true,selectedColor:colors.buttonBg,selectedTextColor:colors.buttonText};
    return marks;
  },[events,holidays,displayDate,colors]);

  const renderEventItem = ({ item }) => (
    <View style={styles.modalEventCard}>
      <Text style={styles.modalEventTitle}>{item.title || 'Untitled'}</Text>
      <View style={styles.modalDetailRow}>
        <CalendarIcon size={12} color={isLight ? colors.textSecondary : colors.textSecondary} />
        <Text style={styles.modalDetailText}>{item.date?.split('T')[0] || 'Unknown date'}</Text>
      </View>
      {item.start_time && (
        <View style={styles.modalDetailRow}>
          <Clock size={12} color={isLight ? colors.textSecondary : colors.textSecondary} />
          <Text style={styles.modalDetailText}>
            {item.start_time.substring(0,5)} {item.end_time ? `- ${item.end_time.substring(0,5)}` : ''}
          </Text>
        </View>
      )}
      {item.place && (
        <View style={styles.modalDetailRow}>
          <MapPin size={12} color={isLight ? colors.textSecondary : colors.textSecondary} />
          <Text style={styles.modalDetailText}>{item.place}</Text>
        </View>
      )}
      <Text style={styles.modalEventDesc}>{item.description || 'No description provided.'}</Text>
    </View>
  );

  const renderHolidayItem = ({ item }) => (
    <View style={styles.modalHolidayCard}>
      <Text style={styles.modalHolidayName}>{item.title}</Text>
      <Text style={styles.modalHolidayDate}>{item.date}</Text>
      <View style={styles.modalHolidayBadge}>
        <Text style={styles.modalHolidayBadgeText}>HOLIDAY</Text>
      </View>
    </View>
  );

  return (
    <>
      <StatusBar barStyle={isDark ? "light-content" : "dark-content"} backgroundColor={styles.safeArea.backgroundColor} />
      <SafeAreaView edges={['top', 'left', 'right']} style={styles.safeArea}>
        <View style={styles.calendarTopBar}>
          <View style={styles.monthHeadingRow}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={showMonth ? 'Hide month calendar' : 'Show month calendar'}
              accessibilityState={{ expanded: showMonth }}
              onPress={toggleMonth}
              style={styles.monthHeadingButton}
            >
              <Text style={styles.monthHeadingText}>
                {agendaFormat(visibleMonth.slice(0,7)+'-01',{month:'long',year:'numeric'})}
              </Text>
              {showMonth ? <ChevronUp size={18} color={colors.textSecondary}/> : <ChevronDown size={18} color={colors.textSecondary}/>}
            </TouchableOpacity>
            <View style={styles.monthNavigationRow}>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Previous month" onPress={()=>{changeMonth(-1);agendaScroll.current?.scrollTo({y:0,animated:false});}} style={styles.monthArrow}><ChevronLeft size={20} color={colors.textPrimary}/></TouchableOpacity>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Next month" onPress={()=>{changeMonth(1);agendaScroll.current?.scrollTo({y:0,animated:false});}} style={styles.monthArrow}><ChevronRight size={20} color={colors.textPrimary}/></TouchableOpacity>
            </View>
          </View>
        </View>
        <ScrollView
          ref={agendaScroll}
          contentContainerStyle={styles.scroll}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={isLight ? colors.textPrimary : "#FFFFFF"} />}
          showsVerticalScrollIndicator={false}
        >
          {showMonth && <View style={styles.monthGrid}>
            <View style={styles.weekRow}>
              {['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map((day)=><View key={day} style={styles.weekdayCell}><Text style={styles.weekdayText}>{day.slice(0,1)}</Text></View>)}
            </View>
            {Array.from({length:monthDays.length/7},(_,week)=><View key={week} style={styles.weekRow}>
              {monthDays.slice(week*7,week*7+7).map(day=>{
                const mark=calendarMarks[day.dateString];
                const selected=day.dateString===displayDate;
                const today=day.dateString===todayStr;
                return <TouchableOpacity key={day.dateString} accessibilityRole="button" accessibilityLabel={`${agendaFormat(day.dateString,{weekday:'long',month:'long',day:'numeric',year:'numeric'})}${today?', today':''}${mark?.dots?.length?', calendar items available':''}`} accessibilityState={{selected}} onPress={()=>onDayPress(day)} style={styles.dayCell}>
                  <View style={[styles.dayNumber,selected&&{backgroundColor:colors.buttonBg},!selected&&today&&{borderWidth:1,borderColor:colors.primary}]}>
                    <Text style={[styles.dayNumberText,{color:selected?colors.buttonText:!day.inMonth?colors.muted:today?colors.primary:colors.textPrimary}]}>{day.day}</Text>
                  </View>
                  <View style={styles.dotRow}>{mark?.dots?.map(dot=><View key={dot.key} style={[styles.dayDot,{backgroundColor:dot.color}]}/>)}</View>
                </TouchableOpacity>;
              })}
            </View>)}
          </View>}
          {!!loadError && <TouchableOpacity onPress={loadData} accessibilityRole="button" style={{padding:12,borderRadius:10,borderWidth:1,borderColor:colors.warning,marginBottom:12}}><Text style={{color:colors.textPrimary}}>{loadError}</Text><Text style={{color:colors.primary,marginTop:4}}>Retry</Text></TouchableOpacity>}
          <View style={{flexDirection:'row',alignItems:'center',flexWrap:'wrap',gap:8,marginTop:8}}>
            {[['all','All'],['events','Events'],['holidays','Holidays']].map(([key,label])=><TouchableOpacity key={key} accessibilityRole="button" accessibilityState={{selected:agendaFilter===key}} onPress={()=>setAgendaFilter(key)} style={{flexGrow:1,alignItems:'center',justifyContent:'center',minHeight:44,paddingHorizontal:12,borderRadius:8,backgroundColor:agendaFilter===key?colors.selection:'transparent'}}><View style={{flexDirection:'row',alignItems:'center',gap:5}}>{key!=='all'&&<View style={{width:7,height:7,borderRadius:4,backgroundColor:key==='holidays'?colors.danger:colors.primary}}/>}<Text style={{color:agendaFilter===key?colors.primary:colors.textSecondary,fontSize:13,fontFamily:'Inter_18pt-Medium'}}>{label}</Text></View></TouchableOpacity>)}
          </View>
          <View style={styles.agendaHeading}>
            <Text accessibilityRole="header" style={styles.agendaHeadingText}>Agenda · {agendaFormat(displayDate,{month:'short',day:'numeric'})}</Text>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Go to today" onPress={()=>{selectMonth(todayStr);setDisplayDate(todayStr);agendaScroll.current?.scrollTo({y:0,animated:false});}} style={styles.todayButton}>
              <CalendarIcon size={16} color={colors.primary}/><Text style={styles.todayText}>Today</Text>
            </TouchableOpacity>
          </View>
          {loading ? <View style={{padding:20}}><ActivityIndicator color={colors.primary}/></View>:!loadError && <>
            {agenda.length>0&&!selectedHasItems && <Text style={{fontSize:13,color:colors.textSecondary,paddingVertical:8}}>{agendaFilter==='all'?'No events on this date.':'No matching items on this date.'}</Text>}
            {agenda.map((group,index)=>{
              const prev=agenda[index-1];
              return <View key={group.date}>
                {((!prev&&group.month!==visibleMonth.slice(0,7))||(prev&&prev.month!==group.month))&&<View style={{marginTop:12,paddingVertical:10,borderBottomWidth:1,borderBottomColor:colors.border}}><Text style={{fontSize:17,fontFamily:'Inter_18pt-Medium',color:colors.textPrimary}}>{agendaFormat(group.date,{month:'long',year:'numeric'})}</Text></View>}
                {(!prev||prev.week!==group.week||prev.month!==group.month)&&<Text style={{fontSize:12,color:colors.textSecondary,marginTop:14,marginBottom:8,paddingLeft:52}}>{weekLabel(group.week)}</Text>}
                <View style={{flexDirection:'row',gap:10,alignItems:'flex-start',marginBottom:10}}>
                  <View style={{width:42,alignItems:'center',paddingTop:6}}><Text style={{fontSize:11,color:colors.textSecondary}}>{agendaFormat(group.date,{weekday:'short'})}</Text><Text style={{fontSize:22,color:colors.textPrimary,fontFamily:'Inter_18pt-Medium'}}>{Number(group.date.slice(8,10))}</Text></View>
                  <View style={{flex:1,minWidth:0,gap:6}}>{group.items.map(({item,kind},i)=><TouchableOpacity key={`${kind}-${item.id||i}-${i}`} accessibilityRole="button" onPress={()=>setDetail({item,kind,date:group.date})} style={{backgroundColor:kind==='holiday'?colors.secondarySurface:colors.selection,borderLeftWidth:3,borderLeftColor:kind==='holiday'?colors.danger:colors.primary,borderRadius:10,paddingHorizontal:12,paddingVertical:10,minHeight:48,justifyContent:'center',gap:3}}>
                    <Text style={{fontSize:14,fontFamily:'Inter_18pt-Medium',color:colors.textPrimary}}>{item.title||'Untitled event'}</Text>
                    <Text style={{fontSize:12,color:colors.textSecondary}}>{kind==='holiday'?'Reference holiday':item.start_time?`${String(item.start_time).slice(0,5)}${item.end_time?' – '+String(item.end_time).slice(0,5):''}`:'All day'}{item.place?` · ${item.place}`:''}</Text>
                  </TouchableOpacity>)}</View>
                </View>
              </View>;
            })}
            {agenda.length===0&&<Text style={{fontSize:13,color:colors.textSecondary,marginTop:8}}>No upcoming {agendaFilter==='holidays'?'reference holidays':agendaFilter==='events'?'institutional events':'events or reference holidays'} in this year.</Text>}
          </>}
          <Text style={{fontSize:11,lineHeight:16,color:colors.textSecondary,marginTop:14}}>Reference holidays are informational and do not change assigned shifts.</Text>
        </ScrollView>
        <Modal visible={!!detail} animationType="fade" transparent onRequestClose={()=>setDetail(null)}>
          <View style={styles.modalOverlay}>
            <View style={styles.modalContainer}>
              <View style={styles.modalHeader}>
                <Text style={styles.modalTitle}>{detail?.kind==='holiday'?'Reference holiday':'Event details'}</Text>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close details" onPress={()=>setDetail(null)} style={{minHeight:48,minWidth:48,alignItems:'center',justifyContent:'center'}}><X size={22} color={colors.textPrimary}/></TouchableOpacity>
              </View>
              {detail && <ScrollView showsVerticalScrollIndicator={false}>{detail.kind==='holiday'?renderHolidayItem({item:detail.item}):renderEventItem({item:detail.item})}</ScrollView>}
            </View>
          </View>
        </Modal>
      </SafeAreaView>
    </>
  );
}

// DYNAMIC STYLESHEET GENERATOR
const getDynamicStyles = (colors, isLight, layout) => StyleSheet.create(responsiveMobileStyles({
  safeArea: { flex: 1, backgroundColor: isLight ? '#F8FAFC' : colors.background },
  scroll: { paddingHorizontal: 22, paddingBottom: 120, paddingTop: 10 },
  
  calendarTopBar: { width:'100%', maxWidth:layout.maxContent, alignSelf:'center', paddingHorizontal:layout.gutter, paddingTop:6, paddingBottom:2, borderBottomWidth:1, borderBottomColor:colors.border, backgroundColor:colors.background },
  monthHeadingRow: { flexDirection:'row', alignItems:'center', gap:8 },
  monthHeadingButton: { flex:1, minWidth:0, flexDirection:'row', alignItems:'center', gap:6, minHeight:48, paddingVertical:5 },
  monthHeadingText: { flexShrink:1, color:colors.textPrimary, fontSize:layout.narrow?18:22, fontFamily:'Inter_18pt-Medium' },
  todayButton: { minHeight:48, minWidth:48, paddingHorizontal:6, flexDirection:'row', alignItems:'center', justifyContent:'center', gap:4 },
  todayText: { color:colors.primary, fontSize:12, fontFamily:'Inter_18pt-Medium' },
  monthNavigationRow: { flexDirection:'row', alignItems:'center', gap:0 },
  monthArrow: { minWidth:44, minHeight:44, alignItems:'center', justifyContent:'center' },
  monthGrid: { paddingBottom:8, borderBottomWidth:1, borderBottomColor:colors.border },
  weekRow: { flexDirection:'row', alignItems:'stretch' },
  weekdayCell: { flex:1, minWidth:0, alignItems:'center', paddingVertical:6 },
  weekdayText: { color:colors.textSecondary, fontSize:12, fontFamily:'Inter_18pt-Regular' },
  dayCell: { flex:1, minWidth:0, minHeight:44, alignItems:'center', justifyContent:'center', paddingVertical:2 },
  dayNumber: { minWidth:32, minHeight:32, paddingHorizontal:3, paddingVertical:4, borderRadius:18, alignItems:'center', justifyContent:'center' },
  dayNumberText: { fontSize:14, fontFamily:'Inter_18pt-Regular' },
  dotRow: { minHeight:8, flexDirection:'row', alignItems:'center', justifyContent:'center', gap:3 },
  dayDot: { width:5, height:5, borderRadius:3 },
  agendaHeading: { flexDirection:'row', alignItems:'center', justifyContent:'space-between', flexWrap:'wrap', gap:4, marginTop:4, marginBottom:2 },
  agendaHeadingText: { flexShrink:1, color:colors.textPrimary, fontSize:16, fontFamily:'Inter_18pt-Medium' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 10, marginBottom: 28 },
  title: { fontFamily: 'Inter_18pt-Bold', fontSize: 26, color: isLight ? '#0F172A' : colors.textPrimary, letterSpacing: -0.5 },
  
  buttonRow: { flexDirection: 'row', gap: 14, marginBottom: 24 },
  actionButton: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    backgroundColor: isLight ? '#FFFFFF' : colors.surface, paddingVertical: 14, borderRadius: 24,
    borderWidth: 1, borderColor: isLight ? '#E2E8F0' : colors.border, gap: 8,
  },
  holidayButton: { borderColor: isLight ? '#FECACA' : 'rgba(239, 68, 68, 0.4)' },
  actionButtonText: { fontFamily: 'Inter_18pt-Bold', fontSize: 13, color: isLight ? '#0F172A' : colors.textPrimary },
  
  card: {
    backgroundColor: isLight ? '#FFFFFF' : colors.surface, borderRadius: 24, padding: 10,
    borderWidth: 1, borderColor: isLight ? '#E2E8F0' : colors.border,
    shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: isLight ? 0.05 : 0.2, shadowRadius: 10, elevation: 2
  },
  
  modalOverlay: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'center', alignItems: 'center', padding: 20 },
  modalContainer: {
    backgroundColor: isLight ? '#FFFFFF' : colors.surface, borderRadius: 24, padding: 24, width: '100%',
    maxHeight: '80%', borderWidth: 1, borderColor: isLight ? '#E2E8F0' : colors.border,
  },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 },
  modalTitle: { fontFamily: 'Inter_18pt-Bold', fontSize: 18, color: isLight ? '#0F172A' : colors.textPrimary },
  emptyModalText: { fontFamily: 'Inter_18pt-Medium', textAlign: 'center', color: isLight ? '#94A3B8' : colors.textSecondary, marginVertical: 20, fontSize: 14 },
  
  modalEventCard: {
    backgroundColor: isLight ? '#F8FAFC' : colors.iconBg, padding: 18, borderRadius: 16, marginBottom: 14,
    borderLeftWidth: 4, borderLeftColor: isLight ? '#0F172A' : colors.textPrimary, borderWidth: 1, borderColor: isLight ? '#E2E8F0' : colors.border,
  },
  modalEventTitle: { fontFamily: 'Inter_18pt-Bold', fontSize: 15, color: isLight ? '#0F172A' : colors.textPrimary, marginBottom: 8 },
  modalDetailRow: { flexDirection: 'row', alignItems: 'center', marginTop: 6, gap: 8 },
  modalDetailText: { fontFamily: 'Inter_18pt-Medium', color: isLight ? '#64748B' : colors.textSecondary, fontSize: 13 },
  modalEventDesc: { fontFamily: 'Inter_18pt-Regular', marginTop: 12, color: isLight ? '#475569' : colors.textSecondary, fontSize: 13, lineHeight: 20 },
  
  modalHolidayCard: {
    backgroundColor: isLight ? '#FEF2F2' : 'rgba(239, 68, 68, 0.1)', padding: 18, borderRadius: 16, marginBottom: 14,
    borderWidth: 1, borderColor: isLight ? '#FECACA' : 'rgba(239, 68, 68, 0.4)',
  },
  modalHolidayName: { fontFamily: 'Inter_18pt-Bold', fontSize: 15, color: '#DC2626', marginBottom: 6 },
  modalHolidayDate: { fontFamily: 'Inter_18pt-Medium', fontSize: 13, color: '#B91C1C', marginBottom: 14 },
  modalHolidayBadge: {
    backgroundColor: '#FECACA', paddingHorizontal: 10, paddingVertical: 6,
    borderRadius: 8, alignSelf: 'flex-start',
  },
  modalHolidayBadgeText: { fontFamily: 'Inter_18pt-Bold', fontSize: 10, color: '#991B1B', letterSpacing: 0.5 },
}, layout, 'CalendarScreen', colors, isLight));