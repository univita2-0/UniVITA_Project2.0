import { useMobileLayout, responsiveMobileStyles, mobilePalette } from './MobileLayout';
import { mobilePeriod, mobileMoney, paymentLabel } from './MobileLayout';
// src/screens/MyPayrollScreen.js
import React, { useState, useEffect, useCallback, useContext, useMemo } from 'react';
import {
  View, Text, StyleSheet, ScrollView, ActivityIndicator,
  RefreshControl, Modal, TouchableOpacity, StatusBar
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CalendarDays, X, FileText, ChevronRight, Wallet, TrendingDown, ArrowDownToLine, ArrowUpFromLine } from 'lucide-react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ThemeContext, themeColors } from '../context/ThemeContext';
import { API_URL } from './api';

export default function MyPayrollScreen({ navigation }) {
  const getMonthKey = (str) => {
    if (!str) return null;
    const s = String(str).trim().replace(/\s+/g, ' ').split(' | ')[0];
    const monthYearMatch = s.match(/^([A-Za-z]+)\s+(\d{4})$/);
    if (monthYearMatch) {
      const monthNames = [
        'january','february','march','april','may','june',
        'july','august','september','october','november','december'
      ];
      const idx = monthNames.indexOf(monthYearMatch[1].toLowerCase());
      if (idx !== -1) {
        return `${monthYearMatch[2]}-${String(idx + 1).padStart(2, '0')}`;
      }
    }
    const isoMatch = s.match(/^(\d{4})-(\d{2})$/);
    if (isoMatch) return `${isoMatch[1]}-${isoMatch[2]}`;
    return s.toLowerCase();
  };
  const { isDark } = useContext(ThemeContext);
  const colors = mobilePalette(isDark ? themeColors.dark : themeColors.light, !isDark);
  const isLight = !isDark;
  const layout = useMobileLayout();
  const styles = useMemo(() => getDynamicStyles(colors, isLight, layout), [colors, isLight, layout]);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(false);
  const [allPayslips, setAllPayslips] = useState([]);

  const [selectedPayslip, setSelectedPayslip] = useState(null);
  const [showDetailModal, setShowDetailModal] = useState(false);

  const [yearFilter,setYearFilter] = useState('All');
  const [statusFilter,setStatusFilter] = useState('All');
  const yearOf = record => String(record.period_end || '').slice(0,4) || String(record.month_year || '').match(/\b(20\d{2})\b/)?.[1] || '';
  const years = ['All', ...new Set(allPayslips.map(yearOf).filter(Boolean))].sort((a,b)=> a==='All'?-1:b==='All'?1:b.localeCompare(a));
  const sorted = [...allPayslips].sort((a,b) => String(b.period_end || '').localeCompare(String(a.period_end || '')) || Number(b.id)-Number(a.id));
  const currentMonthPayslips = sorted.slice(0,1);
  const pastPayslips = sorted.slice(1).filter(r => (yearFilter==='All'||yearOf(r)===yearFilter) && (statusFilter==='All'||String(r.status||'').toLowerCase()===statusFilter));

  const loadData = useCallback(async () => {
    setError(false);
    try {
      const employeeId = await AsyncStorage.getItem('employee_id');
      if (!employeeId) {
        throw new Error('Employee ID is unavailable. Please sign in again.');
      }
      const token = await AsyncStorage.getItem('auth_token');
      if (!token) throw new Error('Your payroll session is unavailable. Please sign in again.');
      const response = await fetch(`${API_URL}/payroll/employee-history/${encodeURIComponent(employeeId)}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }
      });
      if (!response.ok) throw new Error(`Payroll request failed (HTTP ${response.status}).`);
      const data = await response.json();
      if (!Array.isArray(data)) {
        throw new Error('Invalid payroll history response.');
      }
      setAllPayslips(data);
    } catch (err) {
      console.error('My Payroll load error:', err);
      setError(true);

    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { loadData(); }, [loadData]);

  const onRefresh = () => {
    setRefreshing(true);
    loadData();
  };

  const openDetailModal = (record) => {
    setSelectedPayslip(record);
    setShowDetailModal(true);
  };

  const formatCurrency = mobileMoney;

  const renderCurrentMonthCard = (record) => {
    const totalDeductions = Number(record.sss_deduction || 0) + Number(record.philhealth_deduction || 0) + 
                            Number(record.pagibig_deduction || 0) + Number(record.tax_deduction || 0) + 
                            Number(record.loan_deduction || 0) + Number(record.other_deduction || 0) + Number(record.mbf_deduction || 0) +
                            Number(record.late_deduction || 0);

    return (
      <View style={styles.primaryCard}>
        <View style={styles.primaryCardHeader}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <View style={styles.iconCircle}>
              <Wallet size={20} color={isLight ? "#0F172A" : "#FFFFFF"} strokeWidth={1.5} />
            </View>
            <Text style={styles.primaryCardTitle}>{mobilePeriod(record)}</Text>
          </View>
          <View style={styles.statusBadge}>
            <Text style={styles.statusText}>{paymentLabel(record.status)}</Text>
          </View>
        </View>

        <View style={styles.primaryCardBody}>
          <Text style={styles.netPayLabel}>Net Pay</Text>
          <Text style={styles.netPayValue}>{formatCurrency(record.net_pay)}</Text>
        </View>

        <View style={styles.primaryCardFooter}>
          <View style={styles.footerItem}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 }}>
              <ArrowDownToLine size={14} color={isLight ? "#059669" : "#34D399"} />
              <Text style={styles.footerLabel}>Gross Pay</Text>
            </View>
            <Text style={styles.footerValue}>{formatCurrency(record.gross_pay)}</Text>
          </View>
          <View style={styles.footerDivider} />
          <View style={styles.footerItem}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 }}>
              <ArrowUpFromLine size={14} color={isLight ? "#DC2626" : "#F87171"} />
              <Text style={styles.footerLabel}>Deductions</Text>
            </View>
            <Text style={styles.footerValue}>{formatCurrency(totalDeductions)}</Text>
          </View>
        </View>

        <TouchableOpacity style={styles.viewDetailsBtn} onPress={() => openDetailModal(record)} activeOpacity={0.85}>
          <Text style={styles.viewDetailsBtnText}>View Full Payslip</Text>
          <ChevronRight size={18} color={isLight ? "#0F172A" : colors.textPrimary} />
        </TouchableOpacity>
      </View>
    );
  };

  const renderPastPayslipItem = (record) => (
    <TouchableOpacity 
      style={styles.historyItem} 
      onPress={() => openDetailModal(record)}
      activeOpacity={0.7}
      key={record.id}
    >
      <View style={styles.historyIconWrapper}>
        <FileText size={20} color={isLight ? "#64748B" : colors.textSecondary} strokeWidth={1.5} />
      </View>
      <View style={styles.historyInfo}>
        <Text style={styles.historyMonth}>{mobilePeriod(record)}</Text>
        <Text style={styles.historyHours}>{paymentLabel(record.status)} · {Number(record.total_hours || 0).toFixed(1)} hrs • {Number(record.overtime_hours || 0).toFixed(1)} OT</Text>
      </View>
      <View style={styles.historyAmountWrapper}>
        <Text style={styles.historyAmount}>{formatCurrency(record.net_pay)}</Text>
        <ChevronRight size={18} color={isLight ? "#CBD5E1" : colors.border} />
      </View>
    </TouchableOpacity>
  );

  const renderDetailModal = () => {
    if (!selectedPayslip) return null;
    const p = selectedPayslip;

    // Calculate Itemized Values
    const hourlyRate = Number(p.salary_rate || 0);
    const totalHours = Number(p.total_hours || 0);
    // An inferred hourly calculation may differ from the finalized monthly-payroll basis.
    // Display the backend-provided basic pay when available.
    const basicPay = p.basic_pay != null ? Number(p.basic_pay) : null;
    
    const transport = Number(p.transport_allowance || 0);
    const meal = Number(p.meal_allowance || 0);
    const housing = Number(p.housing_allowance || 0);
    const otPay = Number(p.overtime_pay || 0);
    const gross = p.gross_pay;

    const tax = Number(p.tax_deduction || 0);
    const sss = Number(p.sss_deduction || 0);
    const philhealth = Number(p.philhealth_deduction || 0);
    const pagibig = Number(p.pagibig_deduction || 0);
    const loans = Number(p.loan_deduction || 0);
    const other = Number(p.other_deduction || 0);
    const netPay = p.net_pay;

    // ✅ FIX: Use the direct value from the backend instead of reverse-engineering it
    const lateDeduction = Number(p.late_deduction || 0);

    const mbf = Number(p.mbf_deduction || 0);
    const bonus = Number(p.bonus || 0);
    const totalDeductions = tax + sss + philhealth + pagibig + mbf + loans + other + lateDeduction;

    return (
      <Modal visible={showDetailModal} animationType="fade" transparent onRequestClose={() => setShowDetailModal(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.detailModalContainer}>
            
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>Payslip Details</Text>
                <Text style={styles.modalSubtitle}>{mobilePeriod(p)}</Text><Text style={styles.modalSubtitle}>{paymentLabel(p.status)}</Text>
              </View>
              <TouchableOpacity onPress={() => setShowDetailModal(false)} style={styles.closeButton} activeOpacity={0.8}>
                <X size={20} color={isLight ? "#64748B" : colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 30 }}>
              
              {/* EARNINGS SECTION */}
              <View style={styles.receiptSection}>
                <Text style={styles.sectionTitle}>Earnings</Text>
                
                <View style={styles.receiptRow}>
                  <Text style={styles.receiptLabel}>Basic Pay</Text>
                  <Text style={styles.receiptValue}>{basicPay == null || !Number.isFinite(basicPay) ? 'Included in gross pay' : formatCurrency(basicPay)}</Text>
                </View>

                {bonus > 0 && (<View style={styles.receiptRow}><Text style={styles.receiptLabel}>Bonus / 13th Month</Text><Text style={styles.receiptValue}>{formatCurrency(bonus)}</Text></View>)}
                {otPay > 0 && (
                  <View style={styles.receiptRow}>
                    <Text style={styles.receiptLabel}>Overtime Pay ({Number(p.overtime_hours || 0).toFixed(1)} hrs)</Text>
                    <Text style={styles.receiptValue}>{formatCurrency(otPay)}</Text>
                  </View>
                )}

                {transport > 0 && (
                  <View style={styles.receiptRow}>
                    <Text style={styles.receiptLabel}>Transport Allowance</Text>
                    <Text style={styles.receiptValue}>{formatCurrency(transport)}</Text>
                  </View>
                )}

                {meal > 0 && (
                  <View style={styles.receiptRow}>
                    <Text style={styles.receiptLabel}>Meal Allowance</Text>
                    <Text style={styles.receiptValue}>{formatCurrency(meal)}</Text>
                  </View>
                )}

                {housing > 0 && (
                  <View style={styles.receiptRow}>
                    <Text style={styles.receiptLabel}>Housing Allowance</Text>
                    <Text style={styles.receiptValue}>{formatCurrency(housing)}</Text>
                  </View>
                )}
                
                <View style={styles.receiptDivider} />
                <View style={styles.receiptRow}>
                  <Text style={styles.receiptLabelPremium}>Total Gross Pay</Text>
                  <Text style={styles.receiptValuePremium}>{formatCurrency(gross)}</Text>
                </View>
              </View>

              {/* DEDUCTIONS SECTION */}
              <View style={styles.receiptSection}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 16 }}>
                  <TrendingDown size={18} color={isLight ? "#EF4444" : "#F87171"} strokeWidth={1.5} />
                  <Text style={[styles.sectionTitle, { marginBottom: 0 }]}>Deductions</Text>
                </View>
                
                <View style={styles.receiptRow}>
                  <Text style={styles.receiptLabel}>Withholding Tax</Text>
                  <Text style={styles.receiptValueRed}>-{formatCurrency(tax)}</Text>
                </View>
                <View style={styles.receiptRow}>
                  <Text style={styles.receiptLabel}>SSS Contribution</Text>
                  <Text style={styles.receiptValueRed}>-{formatCurrency(sss)}</Text>
                </View>
                <View style={styles.receiptRow}>
                  <Text style={styles.receiptLabel}>PhilHealth</Text>
                  <Text style={styles.receiptValueRed}>-{formatCurrency(philhealth)}</Text>
                </View>
                <View style={styles.receiptRow}>
                  <Text style={styles.receiptLabel}>Pag-IBIG</Text>
                  <Text style={styles.receiptValueRed}>-{formatCurrency(pagibig)}</Text>
                </View>

                {lateDeduction > 0 && (
                  <View style={styles.receiptRow}>
                    <Text style={styles.receiptLabel}>Late / Undertime</Text>
                    <Text style={styles.receiptValueRed}>-{formatCurrency(lateDeduction)}</Text>
                  </View>
                )}

                {mbf > 0 && (<View style={styles.receiptRow}><Text style={styles.receiptLabel}>MBF</Text><Text style={styles.receiptValueRed}>-{formatCurrency(mbf)}</Text></View>)}
                {loans > 0 && (
                  <View style={styles.receiptRow}>
                    <Text style={styles.receiptLabel}>Loans / Advances</Text>
                    <Text style={styles.receiptValueRed}>-{formatCurrency(loans)}</Text>
                  </View>
                )}
                
                {other > 0 && (
                  <View style={styles.receiptRow}>
                    <Text style={styles.receiptLabel}>Other Deductions</Text>
                    <Text style={styles.receiptValueRed}>-{formatCurrency(other)}</Text>
                  </View>
                )}
                
                <View style={styles.receiptDivider} />
                <View style={styles.receiptRow}>
                  <Text style={styles.receiptLabelPremium}>Total Deductions</Text>
                  <Text style={[styles.receiptValuePremium, { color: isLight ? '#EF4444' : '#F87171' }]}>-{formatCurrency(totalDeductions)}</Text>
                </View>
              </View>

              {/* NET PAY HIGHLIGHT */}
              <View style={styles.netPayHighlight}>
                <Text style={styles.netPayHighlightLabel}>Net Pay</Text>
                <Text style={styles.netPayHighlightValue}>{formatCurrency(netPay)}</Text>
              </View>
            </ScrollView>
          </View>
        </View>
      </Modal>
    );
  };

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={isLight ? "#0F172A" : colors.textPrimary} />
      </View>
    );
  }

  return (
    <>
      <StatusBar barStyle={isDark ? "light-content" : "dark-content"} backgroundColor={colors.background} />
      <SafeAreaView edges={['left', 'right']} style={styles.container}>
        <ScrollView
          contentContainerStyle={styles.scroll}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={isLight ? "#0F172A" : colors.textPrimary} />}
        >
          <Text style={styles.sectionHeading}>Latest Payslip</Text>
          {error && sorted.length>0 && <TouchableOpacity onPress={loadData} style={{padding:12,marginBottom:12}}><Text style={{color:colors.textSecondary}}>Refresh failed. Showing last loaded payroll records. Tap to retry.</Text></TouchableOpacity>}
          
          {error && !sorted.length ? (
            <View style={styles.emptyCard}>
              <View style={styles.emptyIconWrapper}>
                <CalendarDays size={32} color="#EF4444" strokeWidth={1.5} />
              </View>
              <Text style={styles.emptyText}>Failed to load payslips</Text>
              <Text style={styles.emptySubtext}>Please check your internet connection.</Text>
              <TouchableOpacity style={styles.viewDetailsBtn} onPress={loadData} activeOpacity={0.85}>
                <Text style={styles.viewDetailsBtnText}>Tap to Retry</Text>
              </TouchableOpacity>
            </View>
          ) : currentMonthPayslips.length > 0 ? (
            currentMonthPayslips.map(record => <React.Fragment key={record.id}>{renderCurrentMonthCard(record)}</React.Fragment>)
          ) : (
            <View style={styles.emptyCard}>
              <View style={styles.emptyIconWrapper}>
                <CalendarDays size={32} color={isLight ? "#94A3B8" : colors.textSecondary} strokeWidth={1.5} />
              </View>
              <Text style={styles.emptyText}>No payslip yet</Text>
              <Text style={styles.emptySubtext}>
                Your finalized payslip will appear here once HR releases it for the applicable payroll cutoff.
              </Text>
            </View>
          )}

          {sorted.length > 1 && (
            <View style={styles.historySection}>
              <Text style={styles.sectionHeading}>Payroll Records</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{gap:8,paddingBottom:8}}>{years.map(y=><TouchableOpacity key={y} accessibilityRole="button" accessibilityState={{selected:yearFilter===y}} onPress={()=>setYearFilter(y)} style={{padding:12,borderRadius:8,borderWidth:1,borderColor:yearFilter===y?colors.primary:colors.border}}><Text style={{color:colors.textPrimary,fontSize:13}}>{y==='All'?'All years':y}</Text></TouchableOpacity>)}</ScrollView>
              <View style={{flexDirection:'row',flexWrap:'wrap',gap:8,marginBottom:12}}>{[['All','All statuses'],['paid','Paid'],['pending','Awaiting payment']].map(([key,label])=><TouchableOpacity key={key} accessibilityRole="button" accessibilityState={{selected:statusFilter===key}} onPress={()=>setStatusFilter(key)} style={{padding:12,borderRadius:8,borderWidth:1,borderColor:statusFilter===key?colors.primary:colors.border}}><Text style={{fontSize:13,color:colors.textPrimary}}>{label}</Text></TouchableOpacity>)}</View>
              {!pastPayslips.length && <Text style={{color:colors.textSecondary}}>No previous payslips match the filters.</Text>}
              <View style={styles.historyList}>
                {pastPayslips.map(record => renderPastPayslipItem(record))}
              </View>
            </View>
          )}
        </ScrollView>

        {renderDetailModal()}
      </SafeAreaView>
    </>
  );
}

const getDynamicStyles = (colors, isLight, layout) => StyleSheet.create(responsiveMobileStyles({
  container: { flex: 1, backgroundColor: isLight ? '#F8FAFC' : colors.background },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: isLight ? '#F8FAFC' : colors.background },
  scroll: { paddingHorizontal: 20, paddingBottom: 48, paddingTop: 12, flexGrow: 1 },
  sectionHeading: { fontFamily: 'Inter_18pt-Bold', fontSize: 18, color: isLight ? '#0F172A' : colors.textPrimary, marginBottom: 14, letterSpacing: -0.3 },
  
  primaryCard: { backgroundColor: isLight ? '#FFFFFF' : colors.surface, borderRadius: 32, padding: 24, borderWidth: 1, borderColor: isLight ? '#E2E8F0' : colors.border, marginBottom: 36, shadowColor: '#000', shadowOffset: { width: 0, height: 8 }, shadowOpacity: isLight ? 0.04 : 0.15, shadowRadius: 24, elevation: 6 },
  primaryCardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 28 },
  iconCircle: { width: 44, height: 44, borderRadius: 22, backgroundColor: isLight ? '#F1F5F9' : colors.iconBg, justifyContent: 'center', alignItems: 'center' },
  primaryCardTitle: { fontFamily: 'Inter_18pt-Medium', fontSize: 16, color: isLight ? '#0F172A' : colors.textPrimary },
  statusBadge: { backgroundColor: isLight ? '#F8FAFC' : colors.background, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20, borderWidth: 1, borderColor: isLight ? '#E2E8F0' : colors.border },
  statusText: { fontFamily: 'Inter_18pt-Medium', fontSize: 10, color: isLight ? '#64748B' : colors.textSecondary, letterSpacing: 1 },
  
  primaryCardBody: { alignItems: 'center', marginBottom: 32 },
  netPayLabel: { fontFamily: 'Inter_18pt-Regular', fontSize: 13, color: isLight ? '#64748B' : colors.textSecondary, letterSpacing: 0.5, marginBottom: 8, includeFontPadding: false },
  netPayValue: { fontFamily: 'Inter_18pt-Medium', fontSize: 44, color: isLight ? '#0F172A' : colors.textPrimary, letterSpacing: -1.5, includeFontPadding: false, lineHeight: 48 },
  
  primaryCardFooter: { flexDirection: 'row', backgroundColor: isLight ? '#F8FAFC' : colors.background, borderRadius: 20, padding: 18, marginBottom: 20, borderWidth: 1, borderColor: isLight ? '#E2E8F0' : colors.border },
  footerItem: { flex: 1, alignItems: 'center' },
  footerDivider: { width: 1, backgroundColor: isLight ? '#E2E8F0' : colors.border, marginHorizontal: 10 },
  footerLabel: { fontFamily: 'Inter_18pt-Regular', fontSize: 12, color: isLight ? '#64748B' : colors.textSecondary },
  footerValue: { fontFamily: 'Inter_18pt-Medium', fontSize: 16, color: isLight ? '#0F172A' : colors.textPrimary },
  
  viewDetailsBtn: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6, paddingVertical: 12, backgroundColor: isLight ? '#F1F5F9' : colors.iconBg, borderRadius: 16 },
  viewDetailsBtnText: { fontFamily: 'Inter_18pt-Medium', color: isLight ? '#0F172A' : colors.textPrimary, fontSize: 14 },
  
  emptyCard: { alignItems: 'center', paddingHorizontal: 22, paddingVertical: 30, backgroundColor: isLight ? '#FFFFFF' : colors.surface, borderRadius: 20, borderWidth: 1, borderColor: isLight ? '#E2E8F0' : colors.border, borderStyle: 'dashed', marginBottom: 20 },
  emptyIconWrapper: { width: 52, height: 52, borderRadius: 26, backgroundColor: isLight ? '#F8FAFC' : colors.iconBg, justifyContent: 'center', alignItems: 'center', marginBottom: 14 },
  emptyText: { fontFamily: 'Inter_18pt-Medium', fontSize: 16, color: isLight ? '#0F172A' : colors.textPrimary, marginBottom: 8 },
  emptySubtext: { fontFamily: 'Inter_18pt-Regular', fontSize: 13, color: isLight ? '#64748B' : colors.textSecondary, textAlign: 'center', lineHeight: 20 },
  
  historySection: { marginTop: 8 },
  historyList: { backgroundColor: isLight ? '#FFFFFF' : colors.surface, borderRadius: 32, borderWidth: 1, borderColor: isLight ? '#E2E8F0' : colors.border, overflow: 'hidden', shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: isLight ? 0.02 : 0.1, shadowRadius: 16, elevation: 2 },
  historyItem: { flexDirection: 'row', alignItems: 'center', padding: 20, borderBottomWidth: 1, borderBottomColor: isLight ? '#F8FAFC' : colors.border },
  historyIconWrapper: { width: 46, height: 46, borderRadius: 16, backgroundColor: isLight ? '#F8FAFC' : colors.background, justifyContent: 'center', alignItems: 'center', marginRight: 16, borderWidth: 1, borderColor: isLight ? '#E2E8F0' : colors.border },
  historyInfo: { flex: 1 },
  historyMonth: { fontFamily: 'Inter_18pt-Medium', fontSize: 15, color: isLight ? '#0F172A' : colors.textPrimary, marginBottom: 4 },
  historyHours: { fontFamily: 'Inter_18pt-Regular', fontSize: 13, color: isLight ? '#64748B' : colors.textSecondary },
  historyAmountWrapper: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  historyAmount: { fontFamily: 'Inter_18pt-Medium', fontSize: 16, color: isLight ? '#0F172A' : colors.textPrimary },
  
  modalOverlay: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'center', alignItems: 'center', padding: 20 },
  detailModalContainer: { backgroundColor: isLight ? '#FFFFFF' : colors.surface, borderRadius: 32, padding: 28, width: '100%', maxWidth: 420, maxHeight: '85%', borderWidth: 1, borderColor: isLight ? '#E2E8F0' : colors.border },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 24 },
  modalTitle: { fontFamily: 'Inter_18pt-Medium', fontSize: 22, color: isLight ? '#0F172A' : colors.textPrimary, letterSpacing: -0.5 },
  modalSubtitle: { fontFamily: 'Inter_18pt-Regular', fontSize: 14, color: isLight ? '#64748B' : colors.textSecondary, marginTop: 4 },
  closeButton: { width: 40, height: 40, borderRadius: 20, backgroundColor: isLight ? '#F8FAFC' : colors.iconBg, justifyContent: 'center', alignItems: 'center' },
  
  receiptSection: { backgroundColor: isLight ? '#F8FAFC' : colors.background, borderRadius: 24, padding: 20, marginBottom: 16, borderWidth: 1, borderColor: isLight ? '#E2E8F0' : colors.border },
  sectionTitle: { fontFamily: 'Inter_18pt-Medium', fontSize: 12, color: isLight ? '#64748B' : colors.textSecondary, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 16 },
  receiptRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  receiptLabel: { fontFamily: 'Inter_18pt-Regular', fontSize: 13, color: isLight ? '#475569' : colors.textSecondary, flex: 1, paddingRight: 10 },
  receiptValue: { fontFamily: 'Inter_18pt-Medium', fontSize: 14, color: isLight ? '#0F172A' : colors.textPrimary },
  receiptValueRed: { fontFamily: 'Inter_18pt-Medium', fontSize: 14, color: isLight ? '#EF4444' : '#F87171' },
  receiptDivider: { height: 1, backgroundColor: isLight ? '#E2E8F0' : colors.border, marginVertical: 14 },
  receiptLabelPremium: { fontFamily: 'Inter_18pt-Medium', fontSize: 15, color: isLight ? '#0F172A' : colors.textPrimary },
  receiptValuePremium: { fontFamily: 'Inter_18pt-Medium', fontSize: 16, color: isLight ? '#0F172A' : colors.textPrimary },
  
  netPayHighlight: { backgroundColor: isLight ? '#0F172A' : colors.iconBg, borderRadius: 24, padding: 24, alignItems: 'center', marginTop: 8, marginBottom: 16 },
  netPayHighlightLabel: { fontFamily: 'Inter_18pt-Regular', fontSize: 13, color: isLight ? '#94A3B8' : colors.textSecondary, textTransform: 'uppercase', letterSpacing: 1, marginBottom: 8, includeFontPadding: false },
  netPayHighlightValue: { fontFamily: 'Inter_18pt-Medium', fontSize: 36, color: isLight ? '#FFFFFF' : colors.textPrimary, letterSpacing: -1, includeFontPadding: false, lineHeight: 40 },
}, layout, 'MyPayrollScreen', colors, isLight));