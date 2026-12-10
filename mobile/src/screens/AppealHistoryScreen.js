import { mobileFetch } from './MobileSecurity';
import { useMobileLayout, responsiveMobileStyles, mobilePalette } from './MobileLayout';
// src/screens/AppealHistoryScreen.js
import React, { useState, useEffect, useContext, useMemo } from 'react';
import { View, Text, StyleSheet, SafeAreaView, FlatList, TouchableOpacity, ActivityIndicator, StatusBar, Modal, TextInput, Alert, RefreshControl } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Calendar as RNCalendar } from 'react-native-calendars';
import { ArrowLeft, Calendar as CalendarIcon, Clock, CheckCircle, ChevronLeft, ChevronRight, X, Eye, EyeOff } from 'lucide-react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ThemeContext, themeColors } from '../context/ThemeContext';
import { API_URL } from './api';

/* ---------------- Fix #8 helpers ---------------- */
const CANCEL_REASON_MAX_LENGTH = 500;
const CANCEL_REASON_MIN_LENGTH = 0;

const validateCancelReason = (reason) => {
  const trimmed = String(reason || '').trim();
  if (!trimmed) return '';
  if (trimmed.length < CANCEL_REASON_MIN_LENGTH) return `Reason must be at least ${CANCEL_REASON_MIN_LENGTH} characters.`;
  if (trimmed.length > CANCEL_REASON_MAX_LENGTH) return `Reason must not exceed ${CANCEL_REASON_MAX_LENGTH} characters.`;
  return '';
};

const parseLocalDate = (dateStr) => {
  if (!dateStr) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateStr));
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const d = new Date(year, month - 1, day);
  if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) return null;
  return d;
};

const toLocalISODate = (d = new Date()) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const formatTo12Hour = (timeStr) => {
  if (!timeStr || timeStr === '--:--' || timeStr === '00:00:00') return '';
  let cleanStr = String(timeStr).trim();
  if (cleanStr.includes('T')) {
    cleanStr = cleanStr.split('T')[1] || cleanStr;
  }
  cleanStr = cleanStr.split('.')[0].replace('Z', '');
  const parts = cleanStr.split(':');
  if (parts.length < 2) return timeStr;
  let hours = parseInt(parts[0], 10);
  const minutes = parts[1] || '00';
  if (isNaN(hours)) return timeStr;
  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 || 12;
  return `${hours}:${minutes} ${ampm}`;
};

const formatDate = (dateStr) => {
  if (!dateStr) return '—';
  const cleanStr = String(dateStr).substring(0, 10);
  const parts = cleanStr.split('-');
  if (parts.length === 3) {
    const year = parseInt(parts[0], 10);
    const month = parseInt(parts[1], 10) - 1;
    const day = parseInt(parts[2], 10);
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    if (!isNaN(year) && month >= 0 && month < 12 && !isNaN(day)) {
      return `${months[month]} ${day}, ${year}`;
    }
  }
  return cleanStr;
};

const formatDateTime = (dateStr) => {
  if (!dateStr || dateStr === 'Not Recorded') return 'Not Recorded';
  const raw = String(dateStr).trim();
  const clean = raw.replace('T', ' ').split('.')[0].replace('Z', '');
  const [dPart, tPart] = clean.split(' ');

  if (dPart && tPart) {
    const [y, m, d] = dPart.split('-').map(Number);
    const [h, min] = tPart.split(':').map(Number);
    if (!isNaN(y) && !isNaN(m) && !isNaN(d) && !isNaN(h) && !isNaN(min)) {
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const monthStr = months[m - 1] || 'Jan';
      const ampm = h >= 12 ? 'PM' : 'AM';
      const hour12 = h % 12 || 12;
      return `${monthStr} ${d}, ${y}, ${hour12}:${String(min).padStart(2, '0')} ${ampm}`;
    }
  }

  const d = new Date(raw);
  if (isNaN(d.getTime())) return raw || 'Not Recorded';
  return d.toLocaleString('en-US', {
    month: 'short', day: 'numeric', year: 'numeric',
    hour: 'numeric', minute: '2-digit', hour12: true
  });
};

const getStatusTheme = (status, isLight) => {
  const s = status?.toLowerCase();
  const palette = isLight ? themeColors.light : themeColors.dark;
  if (s === 'approved') return { bg: palette.successSurface, text: palette.success };
  if (s === 'rejected') return { bg: palette.dangerSurface, text: palette.danger };
  if (s === 'cancelled') return { bg: palette.secondarySurface, text: palette.textSecondary };
  return { bg: palette.warningSurface, text: palette.warning };
};

const ITEMS_PER_PAGE = 10;

export default function AppealHistoryScreen({ navigation, route }) {
  const insets = useSafeAreaInsets();
  const { isDark } = useContext(ThemeContext);
  const colors = mobilePalette(isDark ? themeColors.dark : themeColors.light, !isDark);
  const isLight = !isDark;
  const layout = useMobileLayout();
  const styles = useMemo(() => getDynamicStyles(colors, isLight, layout), [colors, isLight, layout]);

  const [allHistory, setAllHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState('');

  const [activeTab, setActiveTab] = useState('pending');
  const [filterDate, setFilterDate] = useState(new Date());
  const [page, setPage] = useState(1);
  const [showCalendarModal, setShowCalendarModal] = useState(false);
  const [expandedId, setExpandedId] = useState(null);

  const [showCancelModal, setShowCancelModal] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelError, setCancelError] = useState('');
  const [selectedRequestId, setSelectedRequestId] = useState(null);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => { loadHistory(); }, []);

  // C15: Locate the request referenced by a notification, including older months.
  useEffect(() => {
    const target = route?.params?.targetId;
    if (!target || allHistory.length === 0) return;
    const index = allHistory.findIndex(item => String(item.id) === String(target));
    if (index < 0) return;
    const item = allHistory[index];
    const day = String(item.date || '').slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(day)) {
      const [y, m] = day.split('-').map(Number);
      setFilterDate(new Date(y, m - 1, 1));
    }
    const status = String(item.status || '').toLowerCase();
    setActiveTab(status === 'pending' ? 'pending' : 'history');
    setExpandedId(item.id);
    // Show enough results for the target without changing existing pagination.
    const matching = allHistory.filter(r => {
      const d = String(r.date || '').slice(0, 7);
      const s = String(r.status || 'pending').toLowerCase();
      return d === day.slice(0, 7) && (status === 'pending' ? s === 'pending' : s !== 'pending');
    });
    const targetIndex = matching.findIndex(r => String(r.id) === String(target));
    setPage(Math.max(1, Math.ceil((targetIndex + 1) / ITEMS_PER_PAGE)));
    navigation.setParams({ targetId: undefined });
  }, [allHistory, route?.params?.targetId]);



  const loadHistory = async () => {
    setLoadError('');
    try {
      const token = await AsyncStorage.getItem('auth_token');
      const employeeId = await AsyncStorage.getItem('employee_id');
      if (!employeeId) {
        setLoadError('Employee session not found. Please sign in again.');
        return;
      }
      const res = await mobileFetch(`${API_URL}/attendance-appeals/user/${employeeId}`, {
        headers: { Authorization: `Bearer ${token || ''}` }
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      setAllHistory(Array.isArray(data) ? data : []);
    } catch (err) {
      setLoadError('Unable to load appeal history. Pull down to retry.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const onRefresh = () => { setRefreshing(true); loadHistory(); };

  const closeCancelModal = () => {
    if (cancelling) return;
    setShowCancelModal(false);
    setCancelReason('');
    setCancelError('');
    setSelectedRequestId(null);
  };

  const handleCancelRequest = async () => {
    const validationError = validateCancelReason(cancelReason);
    if (validationError) {
      setCancelError(validationError);
      return;
    }
    if (!selectedRequestId) {
      setCancelError('No request selected. Please reopen the dialog.');
      return;
    }
    setCancelError('');
    setCancelling(true);
    try {
      const token = await AsyncStorage.getItem('auth_token');
      const res = await mobileFetch(`${API_URL}/attendance-appeals/${selectedRequestId}/cancel`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ reason: cancelReason.trim() })
      });

      const data = await res.json();
      if (res.ok && data.success) {
        Alert.alert('Success', 'Request cancelled successfully.');
        closeCancelModal();
        loadHistory();
      } else {
        setCancelError(data.message || 'Failed to cancel request.');
      }
    } catch (err) {
      setCancelError('Server connection failed. Please try again.');
    } finally {
      setCancelling(false);
    }
  };

  const toggleExpand = (id) => setExpandedId(prev => prev === id ? null : id);

  const changeMonth = (offset) => {
    const newDate = new Date(filterDate);
    newDate.setMonth(newDate.getMonth() + offset);
    setFilterDate(newDate);
    setPage(1);
    setExpandedId(null);
  };

  const displayedMonth = filterDate.getMonth();
  const displayedYear = filterDate.getFullYear();
  const monthYearString = filterDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

  const filteredByTab = allHistory.filter(item => {
    const s = item.status?.toLowerCase() || 'pending';
    if (activeTab === 'pending') return s === 'pending';
    return s === 'approved' || s === 'rejected' || s === 'cancelled';
  });

  const filteredHistory = filteredByTab.filter(item => {
    const dateStr = item.date || '';
    if (!dateStr) return false;
    const safeDateString = dateStr.substring(0, 10);
    const [y, m] = safeDateString.split('-').map(Number);
    if (!isNaN(y) && !isNaN(m)) {
      return (m - 1) === displayedMonth && y === displayedYear;
    }
    const d = new Date(safeDateString);
    return d.getMonth() === displayedMonth && d.getFullYear() === displayedYear;
  });

  const paginatedHistory = filteredHistory.slice(0, page * ITEMS_PER_PAGE);

  const handleLoadMore = () => {
    if (page * ITEMS_PER_PAGE < filteredHistory.length) setPage(page + 1);
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.centered}>
        <ActivityIndicator size="large" color={colors.primary} />
      </SafeAreaView>
    );
  }

  const confirmDisabled = cancelling || !!validateCancelReason(cancelReason);

  return (
    <>
      <StatusBar barStyle={isDark ? 'light-content' : 'dark-content'} backgroundColor={colors.background} />
      <SafeAreaView style={[styles.container, { paddingTop: insets.top }]}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => navigation.goBack()} style={styles.backButton}>
            <ArrowLeft size={24} color={isLight ? colors.textPrimary : colors.textPrimary} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Appeal History</Text>
          <View style={{ width: 40 }} />
        </View>

        <View style={styles.tabContainer}>
          <TouchableOpacity style={[styles.tab, activeTab === 'pending' && styles.activeTab]} onPress={() => { setActiveTab('pending'); setPage(1); setExpandedId(null); }} activeOpacity={0.8}>
            <Text style={[styles.tabText, activeTab === 'pending' && styles.activeTabText]}>Pending</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.tab, activeTab === 'history' && styles.activeTab]} onPress={() => { setActiveTab('history'); setPage(1); setExpandedId(null); }} activeOpacity={0.8}>
            <Text style={[styles.tabText, activeTab === 'history' && styles.activeTabText]}>History</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.filterNavigator}>
          <TouchableOpacity onPress={() => changeMonth(-1)} style={styles.navButton} activeOpacity={0.7}>
            <ChevronLeft size={20} color={isLight ? colors.textPrimary : colors.textPrimary} />
          </TouchableOpacity>
          <TouchableOpacity style={styles.dateRangeContainer} onPress={() => setShowCalendarModal(true)} activeOpacity={0.7}>
            <CalendarIcon size={16} color={colors.primary} />
            <Text style={styles.dateRangeText}>{monthYearString}</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => changeMonth(1)} style={styles.navButton} activeOpacity={0.7}>
            <ChevronRight size={20} color={isLight ? colors.textPrimary : colors.textPrimary} />
          </TouchableOpacity>
        </View>

        {loadError ? <Text style={styles.errorText}>{loadError}</Text> : null}

        <FlatList
          data={paginatedHistory}
          keyExtractor={(item) => String(item.id ?? `app-${item.date ?? ''}-${item.created_at ?? ''}`)}
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={isLight ? colors.textPrimary : '#FFFFFF'} />}
          renderItem={({ item }) => {
            const statusTheme = getStatusTheme(item.status, isLight);
            const isExpanded = expandedId === item.id;

            return (
              <View style={styles.historyCard}>
                <View style={styles.cardHeader}>
                  <CalendarIcon size={18} color={colors.primary} strokeWidth={2} />
                  <Text style={styles.date}>{formatDate(item.date)}</Text>
                  <View style={[styles.statusBadge, { backgroundColor: statusTheme.bg }]}>
                    <Text style={[styles.statusText, { color: statusTheme.text }]}>{item.status?.toUpperCase() || 'PENDING'}</Text>
                  </View>
                  <TouchableOpacity onPress={() => toggleExpand(item.id)} style={styles.eyeBtn}>
                    {isExpanded ? <EyeOff size={20} color={colors.primary} /> : <Eye size={20} color={isLight ? colors.textSecondary : colors.textSecondary} />}
                  </TouchableOpacity>
                </View>

                {(item.time_in || item.time_out) && (
                  <View style={styles.cardBody}>
                    <Clock size={16} color={isLight ? colors.textSecondary : colors.textSecondary} />
                    <Text style={styles.time}>
                      {item.time_in ? `In: ${formatTo12Hour(item.time_in)}` : ''} {item.time_out ? `Out: ${formatTo12Hour(item.time_out)}` : ''}
                    </Text>
                  </View>
                )}

                {item.reason && <Text style={styles.reason}>{item.reason}</Text>}

                {item.image_url && (
                  <View style={styles.attachmentBadge}>
                    <CheckCircle size={14} color={colors.success} />
                    <Text style={[styles.attachmentText, { color: colors.success }]}>Supporting Proof Attached</Text>
                  </View>
                )}

                {item.status?.toLowerCase() === 'pending' && (
                  <TouchableOpacity
                    style={{ backgroundColor: '#EF4444', padding: 12, borderRadius: 12, marginTop: 12, alignItems: 'center' }}
                    onPress={() => {
                      setSelectedRequestId(item.id);
                      setCancelReason('');
                      setCancelError('');
                      setShowCancelModal(true);
                    }}
                  >
                    <Text style={{ color: '#FFFFFF', fontFamily: 'Inter_18pt-Bold', fontSize: 14 }}>Cancel Request</Text>
                  </TouchableOpacity>
                )}

                {isExpanded && (
                  <View style={styles.expandedContainer}>
                    <View style={styles.expandedRow}>
                      <Text style={styles.expandedLabel}>Submitted On:</Text>
                      <Text style={styles.expandedValue}>{formatDateTime(item.submitted_at || item.created_at)}</Text>
                    </View>
                    {(item.status?.toLowerCase() !== 'pending') && (
                      <View style={styles.expandedRow}>
                        <Text style={styles.expandedLabel}>
                          {item.status?.toLowerCase() === 'approved' ? 'Approved On:' : item.status?.toLowerCase() === 'cancelled' ? 'Cancelled On:' : 'Rejected On:'}
                        </Text>
                        <Text style={styles.expandedValue}>{formatDateTime(item.reviewed_at || item.updated_at || item.processed_at)}</Text>
                      </View>
                    )}
                    {(item.admin_remarks || item.admin_notes) && (
                      <View style={styles.expandedRow}>
                        <Text style={styles.expandedLabel}>Remarks:</Text>
                        <Text style={styles.expandedValue}>{item.admin_remarks || item.admin_notes}</Text>
                      </View>
                    )}
                  </View>
                )}
              </View>
            );
          }}
          ListEmptyComponent={<Text style={styles.emptyText}>No {activeTab === 'pending' ? 'pending' : 'past'} requests found for {monthYearString}.</Text>}
          ListFooterComponent={
            page * ITEMS_PER_PAGE < filteredHistory.length ? (
              <TouchableOpacity style={styles.loadMoreBtn} onPress={handleLoadMore} activeOpacity={0.8}>
                <Text style={styles.loadMoreText}>Load More</Text>
              </TouchableOpacity>
            ) : null
          }
        />

        <Modal visible={showCalendarModal} transparent animationType="fade" onRequestClose={() => setShowCalendarModal(false)}>
          <View style={styles.modalOverlay}>
            <View style={styles.calendarModalContent}>
              <View style={styles.modalHeaderRow}>
                <Text style={styles.modalTitle}>Select Month</Text>
                <TouchableOpacity onPress={() => setShowCalendarModal(false)}>
                  <X size={22} color={isLight ? colors.textSecondary : colors.textSecondary} />
                </TouchableOpacity>
              </View>
              <RNCalendar
                current={toLocalISODate(filterDate)}
                onDayPress={(day) => {
                  const parsed = parseLocalDate(day.dateString);
                  setFilterDate(parsed || new Date());
                  setPage(1);
                  setExpandedId(null);
                  setShowCalendarModal(false);
                }}
                theme={{
                  calendarBackground: 'transparent',
                  textDayFontFamily: 'Inter_18pt-Medium',
                  textMonthFontFamily: 'Inter_18pt-Bold',
                  textDayHeaderFontFamily: 'Inter_18pt-Bold',
                  selectedDayBackgroundColor: colors.buttonBg, selectedDayTextColor:colors.buttonText,
                  todayTextColor: colors.primary,
                  arrowColor: colors.primary,
                  monthTextColor: colors.textPrimary,
                  dayTextColor: colors.textPrimary,
                  textSectionTitleColor: colors.textSecondary, textDisabledColor:colors.textSecondary,
                }}
              />
            </View>
          </View>
        </Modal>

        <Modal visible={showCancelModal} transparent animationType="fade" onRequestClose={closeCancelModal}>
          <View style={styles.modalOverlay}>
            <View style={styles.calendarModalContent}>
              <Text style={[styles.modalTitle, { marginBottom: 10 }]}>Cancel Request</Text>
              <Text style={{ fontFamily: 'Inter_18pt-Medium', fontSize: 14, color: isLight ? colors.textSecondary : colors.textSecondary, marginBottom: 10 }}>
                Please provide a reason for cancelling this request:
              </Text>
              <TextInput
                style={{
                  fontFamily: 'Inter_18pt-Medium',
                  borderWidth: 1,
                  borderColor: cancelError ? '#EF4444' : (isLight ? colors.border : colors.border),
                  borderRadius: 12,
                  padding: 12,
                  fontSize: 14,
                  color: isLight ? colors.textPrimary : colors.textPrimary,
                  backgroundColor: isLight ? colors.surface : colors.surface,
                  height: 100,
                  textAlignVertical: 'top'
                }}
                multiline
                maxLength={CANCEL_REASON_MAX_LENGTH}
                placeholder="Reason for cancellation..."
                placeholderTextColor={colors.textSecondary}
                value={cancelReason}
                onChangeText={(t) => { setCancelReason(t); if (cancelError) setCancelError(''); }}
              />
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 }}>
                {cancelError ? <Text style={styles.inlineError}>{cancelError}</Text> : <View />}
                <Text style={styles.charCounter}>{cancelReason.length} / {CANCEL_REASON_MAX_LENGTH}</Text>
              </View>
              <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 10 }}>
                <TouchableOpacity onPress={closeCancelModal} style={{ padding: 12 }} disabled={cancelling}>
                  <Text style={{ color: colors.textSecondary, fontFamily: 'Inter_18pt-Medium' }}>Close</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={handleCancelRequest}
                  disabled={confirmDisabled}
                  style={{ backgroundColor: confirmDisabled ? '#FCA5A5' : '#EF4444', padding: 12, borderRadius: 8 }}
                >
                  <Text style={{ color: '#FFF', fontFamily: 'Inter_18pt-Bold' }}>{cancelling ? 'Cancelling...' : 'Confirm Cancel'}</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>

      </SafeAreaView>
    </>
  );
}

const getDynamicStyles = (colors, isLight, layout) => StyleSheet.create(responsiveMobileStyles({
  container: { flex: 1, backgroundColor: isLight ? '#F8FAFC' : colors.background },
  centered: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: isLight ? '#F8FAFC' : colors.background },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: isLight ? '#E2E8F0' : colors.border, backgroundColor: isLight ? '#FFFFFF' : colors.surface },
  backButton: { padding: 4 },
  headerTitle: { fontFamily: 'Inter_18pt-Bold', fontSize: 20, color: isLight ? '#0F172A' : colors.textPrimary },
  tabContainer: { flexDirection: 'row', marginHorizontal: 22, marginTop: 16, backgroundColor: isLight ? '#F1F5F9' : colors.surface, borderRadius: 20, padding: 6, borderWidth: 1, borderColor: isLight ? '#E2E8F0' : colors.border },
  tab: { flex: 1, paddingVertical: 12, borderRadius: 16, alignItems: 'center' },
  activeTab: { backgroundColor: isLight ? '#FFFFFF' : colors.iconBg, shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: isLight ? 0.05 : 0.2, shadowRadius: 4, elevation: 2 },
  tabText: { fontFamily: 'Inter_18pt-Bold', fontSize: 13, color: isLight ? '#64748B' : colors.textSecondary },
  activeTabText: { color: isLight ? '#0F172A' : colors.textPrimary },
  filterNavigator: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: isLight ? '#FFFFFF' : colors.surface, paddingVertical: 14, paddingHorizontal: 20, borderRadius: 24, marginBottom: 4, marginHorizontal: 22, marginTop: 16, borderWidth: 1, borderColor: isLight ? '#E2E8F0' : colors.border, shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: isLight ? 0.05 : 0.2, shadowRadius: 10, elevation: 2 },
  navButton: { padding: 4 },
  dateRangeContainer: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  dateRangeText: { fontFamily: 'Inter_18pt-Bold', fontSize: 14, color: isLight ? '#0F172A' : colors.textPrimary },
  list: { padding: 22, paddingBottom: 60 },
  historyCard: { backgroundColor: isLight ? '#FFFFFF' : colors.surface, borderRadius: 24, padding: 20, marginBottom: 16, borderWidth: 1, borderColor: isLight ? '#E2E8F0' : colors.border, shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: isLight ? 0.05 : 0.15, shadowRadius: 10, elevation: 2 },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 14 },
  date: { flex: 1, fontFamily: 'Inter_18pt-Bold', fontSize: 16, color: isLight ? '#0F172A' : colors.textPrimary },
  statusBadge: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20 },
  statusText: { fontFamily: 'Inter_18pt-Bold', fontSize: 10, letterSpacing: 0.5 },
  eyeBtn: { padding: 4, marginLeft: 4 },
  cardBody: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
  time: { fontFamily: 'Inter_18pt-Bold', fontSize: 14, color: isLight ? '#334155' : colors.textPrimary },
  reason: { fontFamily: 'Inter_18pt-Regular', fontSize: 14, color: isLight ? '#64748B' : colors.textSecondary, marginTop: 10, backgroundColor: isLight ? '#F1F5F9' : colors.background, padding: 12, borderRadius: 12 },
  attachmentBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10, backgroundColor: isLight ? '#ECFDF5' : 'rgba(5, 150, 105, 0.15)', padding: 10, borderRadius: 12 },
  attachmentText: { fontFamily: 'Inter_18pt-Bold', fontSize: 12 },
  expandedContainer: { marginTop: 16, paddingTop: 16, borderTopWidth: 1, borderTopColor: isLight ? '#F1F5F9' : colors.border },
  expandedRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 },
  expandedLabel: { fontFamily: 'Inter_18pt-Medium', fontSize: 12, color: isLight ? '#64748B' : colors.textSecondary },
  expandedValue: { fontFamily: 'Inter_18pt-Bold', fontSize: 12, color: isLight ? '#0F172A' : colors.textPrimary, textAlign: 'right', flex: 1, marginLeft: 10 },
  emptyText: { fontFamily: 'Inter_18pt-Medium', textAlign: 'center', color: isLight ? '#94A3B8' : colors.textSecondary, marginTop: 50, fontSize: 15 },
  errorText: { fontFamily: 'Inter_18pt-Medium', color: '#EF4444', fontSize: 12, marginTop: 10, marginHorizontal: 22 },
  inlineError: { fontFamily: 'Inter_18pt-Medium', color: '#EF4444', fontSize: 12, flex: 1, marginRight: 8 },
  charCounter: { fontFamily: 'Inter_18pt-Medium', fontSize: 11, color: isLight ? '#94A3B8' : colors.textSecondary },
  loadMoreBtn: { backgroundColor: isLight ? '#F1F5F9' : colors.iconBg, padding: 16, borderRadius: 16, alignItems: 'center', marginTop: 10, marginBottom: 20 },
  loadMoreText: { fontFamily: 'Inter_18pt-Bold', fontSize: 14, color: colors.primary },
  modalOverlay: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'center', alignItems: 'center', padding: 20 },
  calendarModalContent: { backgroundColor: isLight ? '#FFFFFF' : colors.surface, borderRadius: 24, padding: 20, width: '100%', maxWidth: 400, borderWidth: 1, borderColor: isLight ? '#E2E8F0' : colors.border },
  modalHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  modalTitle: { fontFamily: 'Inter_18pt-Bold', fontSize: 18, color: isLight ? '#0F172A' : colors.textPrimary },
}, layout, 'AppealHistoryScreen', colors, isLight));