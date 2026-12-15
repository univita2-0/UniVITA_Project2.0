import { themeColors } from '../context/ThemeContext';
import { useIsFocused } from '@react-navigation/native';
import { useMobileLayout, responsiveMobileStyles } from './MobileLayout';
// src/screens/LoginScreen.js
import React, { useState, useRef, useEffect } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet, Alert,
  ActivityIndicator, Modal, ScrollView, Keyboard, KeyboardAvoidingView, Platform, StatusBar, Animated, DeviceEventEmitter
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { registerMobilePush, storeSessionMarker } from './MobileSecurity';
import axios from 'axios';
import { loginUser, sendOtp, verifyOtp, verifyResetOtp, forgotPassword, resetPassword, API_URL, resetC11SessionNotification, submitMobileDeviceReset } from './api';
import { AlertCircle, CheckCircle2, Eye, EyeOff, CheckSquare, Square } from 'lucide-react-native';

const DEVICE_REASONS = [
  ['lost','Lost'], ['stolen','Stolen'], ['damaged','Damaged'],
  ['replaced','Replaced'], ['reinstalled','Reinstalled app'], ['other','Other']
];

export default function LoginScreen({ navigation }) {
  const layout = useMobileLayout();
  // Authentication always uses navy slate; do not change the saved app appearance.
  const colors = themeColors.dark;
  const isFocused = useIsFocused();
  const styles = React.useMemo(() => getLoginStyles(layout), [layout]);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [stayLoggedIn, setStayLoggedIn] = useState(true);
  const [loading, setLoading] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [deviceOffer, setDeviceOffer] = useState(null);
  const [deviceReason, setDeviceReason] = useState('lost');
  const [deviceDetails, setDeviceDetails] = useState('');
  const [deviceError, setDeviceError] = useState('');
  const [deviceSubmitting, setDeviceSubmitting] = useState(false);
  const deviceSubmitLock = useRef(false);
  const closeDeviceOffer = () => {
    if (deviceSubmitLock.current) return;
    setDeviceOffer(null); setDeviceDetails(''); setDeviceError('');
  };
  const submitDeviceRequest = async () => {
    if (!deviceOffer?.resetToken || deviceSubmitLock.current) return;
    const details = deviceDetails.trim();
    if (details.length < 5 || details.length > 500) {
      setDeviceError('Enter an explanation of 5–500 characters.'); return;
    }
    deviceSubmitLock.current = true; setDeviceSubmitting(true); setDeviceError('');
    try {
      const result = await submitMobileDeviceReset(deviceOffer.resetToken, deviceReason, details);
      if (result?.success || result?.code === 'DEVICE_REQUEST_PENDING') {
        setDeviceOffer({pending:true, message:result.message || 'A request is pending review.'});
        setDeviceDetails('');
      } else {
        setDeviceError(result?.message || 'Unable to submit request.');
        if (result?.code === 'DEVICE_RESET_EXPIRED') setDeviceOffer(prev => ({...prev, resetToken:null}));
      }
    } finally { deviceSubmitLock.current = false; setDeviceSubmitting(false); }
  };

  // --- Custom Animated Toast State ---
  const [toastMessage, setToastMessage] = useState('');
  const [toastType, setToastType] = useState('error'); 
  const toastAnim = useRef(new Animated.Value(-150)).current; 

  const [showOtpModal, setShowOtpModal] = useState(false);
  const [otp, setOtp] = useState('');
  const [pendingLoginToken, setPendingLoginToken] = useState('');
  const [firstLoginToken, setFirstLoginToken] = useState('');
  const [showFirstLoginModal, setShowFirstLoginModal] = useState(false);
  const [firstLoginPassword, setFirstLoginPassword] = useState('');
  const [firstLoginConfirm, setFirstLoginConfirm] = useState('');
  const [showFirstLoginPassword, setShowFirstLoginPassword] = useState(false);
  const [showFirstLoginConfirm, setShowFirstLoginConfirm] = useState(false);
  const [firstLoginError, setFirstLoginError] = useState('');
  const [firstLoginSaving, setFirstLoginSaving] = useState(false);
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [resendTimer, setResendTimer] = useState(0);
  const [sendingOtpResend, setSendingOtpResend] = useState(false);
  const timerRef = useRef(null);
  useEffect(() => () => { if (timerRef.current) clearInterval(timerRef.current); }, []);

  // --- Password Recovery Flow States ---
  const [showForgotModal, setShowForgotModal] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [resetStep, setResetStep] = useState('email'); 
  const [resetOtp, setResetOtp] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState('');
  const [resetLoading, setResetLoading] = useState(false);
  const [resetTimer, setResetTimer] = useState(0);

  
  // App.js handles session restoration before the navigator is created.
  // Only restore the email/checkbox on the login form here.
  useEffect(() => {
    let cancelled = false;
    const restoreLoginPreference = async () => {
      try {
        const [[, stay], [, rememberedEmail]] = await AsyncStorage.multiGet([
          '@stay_logged_in', '@remembered_email'
        ]);
        if (!cancelled) {
          setStayLoggedIn(stay !== 'false');
          if (rememberedEmail) setEmail(rememberedEmail);
        }
      } catch (error) {
        console.warn('Unable to restore login preferences:', error);
      } finally {
        if (!cancelled) setCheckingSession(false);
      }
    };
    restoreLoginPreference();
    return () => { cancelled = true; };
  }, []);

  const showToast = (message, type = 'error') => {
    setToastMessage(message);
    setToastType(type);
    Animated.sequence([
      Animated.timing(toastAnim, { toValue: Platform.OS === 'ios' ? 65 : 45, duration: 400, useNativeDriver: true }),
      Animated.delay(3000),
      Animated.timing(toastAnim, { toValue: -150, duration: 400, useNativeDriver: true })
    ]).start();
  };

  const renderToast = () => (
    <Animated.View style={[styles.toastContainer, { 
        transform: [{ translateY: toastAnim }],
        backgroundColor: toastType === 'error' ? '#B4232C' : '#166747'
      }]}>
      {toastType === 'error' ? <AlertCircle size={22} color="#FFF" /> : <CheckCircle2 size={22} color="#FFF" />}
      <Text style={styles.toastText}>{toastMessage}</Text>
    </Animated.View>
  );

  const startResendTimer = (setterFn) => {
    setterFn(60);
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = setInterval(() => {
      setterFn(prev => {
        if (prev <= 1) {
          clearInterval(timerRef.current);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
  };

    const saveSession = async (user, token) => {
    if (token) await storeSessionMarker(token);
    const storagePromises = [
      AsyncStorage.setItem('user', JSON.stringify({
        id: user.id,
        employee_id: user.employee_id,
        full_name: user.full_name,
        email: user.email,
        role: user.role,
        monthly_salary: user.monthly_salary || 0,
        work_days_per_month: user.work_days_per_month || 22,
        biometric_enabled: false
      })),
      AsyncStorage.setItem('user_id', String(user.id)),
      AsyncStorage.setItem('user_email', user.email)
    ];

    if (user.employee_id) storagePromises.push(AsyncStorage.setItem('employee_id', user.employee_id));
    if (user.full_name) storagePromises.push(AsyncStorage.setItem('user_name', user.full_name));

    if (stayLoggedIn) {
      storagePromises.push(AsyncStorage.setItem('@stay_logged_in', 'true'));
      storagePromises.push(AsyncStorage.setItem('@remembered_email', user.email));
    } else {
      storagePromises.push(AsyncStorage.setItem('@stay_logged_in', 'false'));
      storagePromises.push(AsyncStorage.removeItem('@remembered_email'));
    }

    if (token) {
      storagePromises.push(AsyncStorage.setItem('auth_token', token));
    }

   
    await Promise.all(storagePromises);

   
    if (token) {
      registerMobilePush(token, true).catch(() => {});
    }
  };

  
const handleLogin = async () => {
  Keyboard.dismiss();

  const emailClean = email.trim().toLowerCase();

  // 1. Validate email and password
  if (!emailClean || !password) {
    showToast('Please enter both email and password', 'error');
    return;
  }

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  if (!emailRegex.test(emailClean)) {
    showToast('Please enter a valid email address', 'error');
    return;
  }

  if (password.length < 6) {
    showToast('Password must be at least 6 characters long', 'error');
    return;
  }

  setLoading(true);
  setPendingLoginToken('');

  try {
    // 2. Verify email and password
    const result = await loginUser(emailClean, password);

    if (!result || !result.success) {
      showToast(
        result?.message || 'Invalid email or password',
        'error'
      );
      return;
    }

    // 3. Preserve existing password-expiration handling
    
if (result.requiresPasswordReset) {
  Alert.alert(
    'Password Expired',
    'Your password has expired. Please reset it using the email verification process.',
    [
      {
        text: 'Reset Password',
        onPress: () => {
          setResetEmail(emailClean);
          setResetStep('email');
          setResetOtp('');
          setResetNewPassword('');
          setResetConfirmPassword('');
          setShowForgotModal(true);
        }
      },
      {
        text: 'Cancel',
        style: 'cancel'
      }
    ]
  );

  return;
}


    // 4. C04: Require a temporary token from backend
    if (!result.tempToken) {
      showToast(
        'Unable to start security verification. Please log in again.',
        'error'
      );
      return;
    }

    // 5. Request OTP using temporary login token
    const otpRes = await sendOtp(
      emailClean,
      result.tempToken
    );

    if (otpRes?.success) {
      // Save temporary token for OTP verification and resend
      setPendingLoginToken(result.tempToken);

      setEmail(emailClean);
      setOtp('');
      setShowOtpModal(true);

      startResendTimer(setResendTimer);

      showToast(
        'OTP verification code sent to your email',
        'success'
      );

    } else {
      showToast(
        otpRes?.message || 'Failed to send OTP verification code',
        'error'
      );
    }

  } catch (error) {
    console.error('Mobile login error:', error);

    showToast(
      'Connection error. Please check your internet connection and try again.',
      'error'
    );

  } finally {
    setLoading(false);
  }
};


    
const handleVerifyOtp = async () => {
  const cleanOtp = String(otp || '').trim();

  if (!/^\d{6}$/.test(cleanOtp)) {
    showToast('Please enter a valid 6-digit OTP', 'error');
    return;
  }

  if (!pendingLoginToken) {
    showToast(
      'Verification session missing. Please log in again.',
      'error'
    );
    setShowOtpModal(false);
    setOtp('');
    return;
  }

  Keyboard.dismiss();
  setVerifyingOtp(true);

  try {
    const result = await verifyOtp(
      email.trim().toLowerCase(),
      cleanOtp,
      pendingLoginToken
    );

    if (result?.code === 'MOBILE_DEVICE_BOUND' && (result.resetToken || result.resetPending)) {
      setDeviceOffer({resetToken:result.resetToken || null, pending:!!result.resetPending,
        message:result.message, previousDecision:result.previousDecision || null});
      setDeviceReason('lost'); setDeviceDetails(''); setDeviceError('');
      setPendingLoginToken(''); setOtp(''); setShowOtpModal(false); setPassword('');
      return;
    }
    if (['MOBILE_DEVICE_BOUND','MOBILE_DEVICE_REQUIRED'].includes(result?.code)) {
      showToast(result.message || 'This account is registered to another device.', 'error');
      setPendingLoginToken(''); setOtp(''); setShowOtpModal(false); setPassword('');
      return;
    }
    if (result?.success && result?.requiresPasswordChange) {
      if (!result.changeToken) {
        showToast('Password setup unavailable. Log in again.', 'error');
        setShowOtpModal(false);
        return;
      }
      setFirstLoginToken(result.changeToken);
      setFirstLoginPassword('');
      setFirstLoginConfirm('');
      setPendingLoginToken('');
      setOtp('');
      setShowOtpModal(false);
      setShowFirstLoginModal(true);
      return;
    }

    if (result?.success && result?.user && result?.token) {
      if (result.user.role !== 'instructor') {
        showToast(
          'Mobile access is restricted to instructors.',
          'error'
        );
        setPendingLoginToken('');
        setOtp('');
        setShowOtpModal(false);
        return;
      }

      // Save the authenticated session BEFORE navigation.
      await saveSession(result.user, result.token);
      resetC11SessionNotification();

      // Remove temporary verification information.
      setPendingLoginToken('');
      setOtp('');
      setPassword('');
      setShowOtpModal(false);

      navigation.reset({
        index: 0,
        routes: [{ name: 'Main' }]
      });
      DeviceEventEmitter.emit('univita:login', result.user.id);

    } else {
      showToast(
        result?.message || 'Invalid OTP',
        'error'
      );

      const message = String(result?.message || '').toLowerCase();

      if (
        message.includes('expired') ||
        message.includes('verification session') ||
        message.includes('login verification')
      ) {
        setPendingLoginToken('');
        setOtp('');
        setShowOtpModal(false);

        showToast(
          'Please enter your password again.',
          'error'
        );
      }
    }

  } catch (error) {
    console.error('OTP verification error:', error);

    showToast(
      'Connection failed. Please try again.',
      'error'
    );

  } finally {
    setVerifyingOtp(false);
  }
};


  
const handleFirstLoginPasswordChange = async () => {
  if (!firstLoginToken) {
    setFirstLoginError('Password setup has expired. Log in again.');
    setShowFirstLoginModal(false);
    return;
  }
  if (firstLoginPassword.length < 8 || !/[A-Z]/.test(firstLoginPassword) ||
    !/[a-z]/.test(firstLoginPassword) || !/[0-9]/.test(firstLoginPassword) ||
    !/[!@#$%^&*(),.?":{}|<>]/.test(firstLoginPassword)) {
  setFirstLoginError('Use at least 8 characters with uppercase, lowercase, a number and a special character.');
  return;
}
  if (firstLoginPassword !== firstLoginConfirm) {
    setFirstLoginError('Confirmation password does not match.');
    return;
  }
  setFirstLoginError('');
  setFirstLoginSaving(true);
  Keyboard.dismiss();
  try {
    const response = await axios.post(
      `${API_URL}/auth/first-login-password`,
      { newPassword: firstLoginPassword },
      { headers: { Authorization: `Bearer ${firstLoginToken}` }, timeout: 15000 }
    );
    if (!response.data?.success) throw new Error(response.data?.message || 'Unable to update password.');
    setFirstLoginToken('');
    setFirstLoginPassword('');
    setFirstLoginConfirm('');
    setPassword('');
    setShowFirstLoginModal(false);
    Alert.alert('Password Created', 'Log in again with your new personal password.');
  } catch (error) {
    setFirstLoginError(error.response?.data?.message || error.message || 'Unable to change password.');
  } finally {
    setFirstLoginSaving(false);
  }
};

const handleResendOtp = async () => {
  if (!pendingLoginToken) {
    showToast(
      'Verification session expired. Please log in again.',
      'error'
    );
    setOtp('');
    setShowOtpModal(false);
    return;
  }

  if (sendingOtpResend || resendTimer > 0) {
    return;
  }

  setSendingOtpResend(true);

  try {
    const result = await sendOtp(
      email.trim().toLowerCase(),
      pendingLoginToken
    );

    if (result?.success) {
      setOtp('');
      startResendTimer(setResendTimer);
      showToast('A new code has been sent', 'success');
    } else {
      showToast(
        result?.message || 'Failed to resend OTP',
        'error'
      );

      const message = String(result?.message || '').toLowerCase();

      if (
        message.includes('expired') ||
        message.includes('verification session') ||
        message.includes('login verification')
      ) {
        setPendingLoginToken('');
        setOtp('');
        setShowOtpModal(false);
      }
    }

  } catch (error) {
    console.error('OTP resend error:', error);
    showToast('Connection error. Please try again.', 'error');

  } finally {
    setSendingOtpResend(false);
  }
};


  const handleForgotPassword = async () => {
    if (!resetEmail.trim()) {
      showToast('Email is required', 'error');
      return;
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(resetEmail)) {
      showToast('Email invalid', 'error');
      return;
    }
    setResetLoading(true);
    try {
      const result = await forgotPassword(resetEmail.trim().toLowerCase());
      if (result.success) {
        setResetStep('otp');
        startResendTimer(setResetTimer);
        showToast('Verification code sent to your email', 'success');
      } else {
        showToast(result.message || 'No account found with this email', 'error');
      }
    } catch (err) {
      showToast('Network error. Please try again.', 'error');
    } finally {
      setResetLoading(false);
    }
  };

  const handleVerifyRecoveryOtp = async () => {
    if (!resetOtp || resetOtp.length !== 6) {
      showToast('Please enter the 6-digit OTP code', 'error');
      return;
    }

    setResetLoading(true);
    try {
      const result = await verifyResetOtp(resetEmail, resetOtp);
      if (result.success) {
        setResetStep('new-password');
        showToast('OTP verified successfully', 'success');
      } else {
        showToast(result.message || 'Invalid OTP', 'error');
      }
    } catch (err) {
      showToast('Invalid OTP or network error', 'error');
    } finally {
      setResetLoading(false);
    }
  };
  
  const handleResetPassword = async () => {
    if (
      !resetNewPassword || 
      resetNewPassword.length < 8 || 
      !/[A-Z]/.test(resetNewPassword) || 
      !/[!@#$%^&*(),.?":{}|<>]/.test(resetNewPassword)
    ) {
      showToast('Password must be at least 8 chars, contain 1 uppercase & 1 special char', 'error');
      return;
    }
    if (resetNewPassword !== resetConfirmPassword) {
      showToast('Passwords do not match', 'error');
      return;
    }
    
    setResetLoading(true);
    try {
      const result = await resetPassword(resetEmail, resetOtp, resetNewPassword);
      if (result.success) {
        showToast('Password reset successfully!', 'success');
        closeForgotModal();
      } else {
        showToast(result.message || 'Password reset failed', 'error');
      }
    } catch (err) {
      showToast('Network error. Please try again.', 'error');
    } finally {
      setResetLoading(false);
    }
  };

  const closeForgotModal = () => {
    setShowForgotModal(false);
    setResetStep('email');
    setResetEmail('');
    setResetOtp('');
    setResetNewPassword('');
    setResetConfirmPassword('');
    setResetTimer(0);
  };

  const resendResetOtp = async () => {
    if (resetTimer > 0) return;
    setResetLoading(true);
    try {
      const result = await forgotPassword(resetEmail);
      if (result.success) {
        startResendTimer(setResetTimer);
        showToast('A new OTP was sent', 'success');
      } else {
        showToast(result.message, 'error');
      }
    } catch (err) {
      showToast('Could not resend code', 'error');
    } finally {
      setResetLoading(false);
    }
  };

  // Splash Screen while validating persistence session
  if (checkingSession) {
    return (
      <SafeAreaView style={[styles.safeArea, { justifyContent: 'center', alignItems: 'center' }]}>
        {isFocused && <StatusBar barStyle="light-content" backgroundColor={colors.background} />}
        <ActivityIndicator size="large" color={colors.primary} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      {isFocused && <StatusBar barStyle="light-content" backgroundColor={colors.background} />}

      {!(showOtpModal || showForgotModal || showFirstLoginModal || deviceOffer) && renderToast()}

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.keyboardView}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.scrollContent}><View style={styles.containerInner}>
          
          <View style={styles.header}>
            <Text style={styles.brandTitle}>
              <Text style={{ color: colors.textPrimary }}>Uni</Text>
              <Text style={{ color: colors.primary }}>VITA</Text>
            </Text>
            <Text style={styles.brandSubtitle}>HCT Academy</Text>
            <View style={styles.headerDivider} />
          </View>

          <View style={styles.card}>
            <Text style={styles.cardHeaderTitle}>Log in</Text>
            
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Email</Text>
              <View style={styles.inputWrapper}>
                <TextInput keyboardAppearance="dark"
                  style={styles.input}
                  placeholder="employee@example.com"
                  placeholderTextColor={colors.placeholder}
                  value={email}
                  onChangeText={(text) => setEmail(text)}
                  autoCapitalize="none"
                  keyboardType="email-address"
                  autoCorrect={false} autoComplete="email" accessibilityLabel="Email"
                />
              </View>
            </View>

            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Password</Text>
              <View style={[styles.inputWrapper, { flexDirection: 'row', alignItems: 'center' }]}>
                <TextInput keyboardAppearance="dark"
                  style={[styles.input, { flex: 1, borderWidth: 0, backgroundColor: 'transparent' }]}
                  secureTextEntry={!showPassword}
                  autoComplete="current-password" accessibilityLabel="Password"
                  placeholder="******"
                  placeholderTextColor={colors.placeholder}
                  value={password}
                  onChangeText={setPassword}
                />
                <TouchableOpacity onPress={() => setShowPassword(!showPassword)} accessibilityRole="button" accessibilityLabel={showPassword ? "Hide password" : "Show password"} style={{ minWidth:48,minHeight:48,alignItems:"center",justifyContent:"center" }} activeOpacity={0.7}>
                  {showPassword ? <EyeOff size={20} color={colors.textSecondary} /> : <Eye size={20} color={colors.textSecondary} />}
                </TouchableOpacity>
              </View>
            </View>

            {/* Stay Logged In Checkbox & Forgot Password Row */}
            <View style={styles.rowBetween}>
              <TouchableOpacity style={styles.checkboxRow} accessibilityRole="checkbox" accessibilityState={{checked:stayLoggedIn}} onPress={() => setStayLoggedIn(!stayLoggedIn)} activeOpacity={0.8}>
                {stayLoggedIn ? <CheckSquare size={18} color={colors.primary} /> : <Square size={18} color={colors.textSecondary} />}
                <Text style={styles.checkboxLabel}>Stay logged in</Text>
              </TouchableOpacity>

              <TouchableOpacity onPress={() => setShowForgotModal(true)} accessibilityRole="button" style={styles.forgotButton} activeOpacity={0.8}>
                <Text style={styles.forgotText}>Forgot Password?</Text>
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              style={[styles.signInButton, loading && styles.buttonDisabled]}
              onPress={handleLogin}
              disabled={loading}
              activeOpacity={0.8}
            >
              {loading ? <ActivityIndicator color="#FFFFFF" size="small" /> : <Text style={styles.signInText}>Log in</Text>}
            </TouchableOpacity>
          </View>
        </View></ScrollView>
      </KeyboardAvoidingView>

      {/* Verified recovery-only flow; no account session is created. */}
      <Modal visible={!!deviceOffer} transparent animationType="fade" onRequestClose={closeDeviceOffer}>
        <KeyboardAvoidingView style={styles.modalOverlay} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <View style={[styles.modalCard, {maxWidth:390, maxHeight:'90%'}]}>
            <ScrollView keyboardShouldPersistTaps="handled" bounces={false}>
              <Text style={styles.modalTitle}>{deviceOffer?.pending ? 'Request pending' : 'Device reset request'}</Text>
              <Text style={styles.modalSubtitle}>{deviceOffer?.message || 'This account is registered to another device.'}</Text>
              {deviceOffer?.previousDecision ? <Text style={styles.firstLoginHelp}>Previous request: {deviceOffer.previousDecision}</Text> : null}
              {!deviceOffer?.pending && !!deviceOffer?.resetToken && <>
                <Text style={styles.inputLabel}>Reason</Text>
                <View style={{flexDirection:'row', flexWrap:'wrap', gap:8, marginBottom:14}}>
                  {DEVICE_REASONS.map(([value,label]) => <TouchableOpacity key={value} accessibilityRole="radio"
                    accessibilityState={{checked:deviceReason===value,disabled:deviceSubmitting}} disabled={deviceSubmitting}
                    onPress={()=>setDeviceReason(value)} style={{paddingHorizontal:12,paddingVertical:12,minHeight:44,borderRadius:6,borderWidth:1,borderColor:deviceReason===value?colors.primary:colors.border,backgroundColor:deviceReason===value?colors.selection:colors.background}}>
                    <Text style={{color:deviceReason===value?colors.primary:colors.textPrimary,fontSize:13}}>{label}</Text>
                  </TouchableOpacity>)}
                </View>
                <Text style={styles.inputLabel}>Explanation</Text>
                <TextInput keyboardAppearance="dark" style={[styles.resetInput,{height:96,textAlignVertical:'top',paddingTop:10,marginBottom:8}]} multiline maxLength={500}
                  editable={!deviceSubmitting} value={deviceDetails} onChangeText={setDeviceDetails}
                  placeholder="Briefly explain why you need a replacement." placeholderTextColor={colors.placeholder} accessibilityLabel="Reset explanation" />
                <Text style={styles.firstLoginHelp}>An administrator must approve this phone. Your account records will not be deleted.</Text>
              </>}
              {!!deviceError && <Text accessibilityRole="alert" style={styles.firstLoginError}>{deviceError}</Text>}
              {!deviceOffer?.pending && !!deviceOffer?.resetToken && <TouchableOpacity disabled={deviceSubmitting} onPress={submitDeviceRequest} style={[styles.modalButton,deviceSubmitting&&styles.buttonDisabled]}>
                {deviceSubmitting ? <ActivityIndicator color="#FFFFFF"/> : <Text style={styles.modalButtonText}>Submit request</Text>}
              </TouchableOpacity>}
              <TouchableOpacity disabled={deviceSubmitting} onPress={closeDeviceOffer} style={{minHeight:48,justifyContent:'center',marginTop:4}}>
                <Text style={styles.cancelText}>Back to sign in</Text>
              </TouchableOpacity>
              {deviceOffer?.pending && <Text style={styles.firstLoginHelp}>Check your registered email for the decision. You can also sign in again to check the status.</Text>}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Login OTP Modal */}
      <Modal visible={showOtpModal} transparent animationType="fade" onRequestClose={() => setShowOtpModal(false)}>
        <KeyboardAvoidingView style={styles.modalOverlay} behavior={Platform.OS === "ios" ? "padding" : "height"}>
          {renderToast()}
          
          <View style={styles.modalCard}><ScrollView keyboardShouldPersistTaps="handled" bounces={false}>
            <Text style={styles.modalTitle}>Verify your sign-in</Text>
            <Text style={styles.modalSubtitle}>Enter the 6-digit security code sent to your email.</Text>
            <TextInput keyboardAppearance="dark"
              style={styles.otpInput}
              placeholder="000000"
              placeholderTextColor={colors.placeholder}
              keyboardType="number-pad"
              maxLength={6}
              value={otp}
              onChangeText={setOtp}
              autoFocus
              textAlign="center"
            />
            <TouchableOpacity
              style={[styles.modalButton, verifyingOtp && styles.buttonDisabled]}
              onPress={handleVerifyOtp}
              disabled={verifyingOtp}
              activeOpacity={0.8}
            >
              <Text style={styles.modalButtonText}>{verifyingOtp ? 'Verifying...' : 'Verify Code'}</Text>
            </TouchableOpacity>
            
            <View style={styles.modalFooterActions}>
              {resendTimer > 0 ? (
                <Text style={styles.timerText}>Resend code in {resendTimer}s</Text>
              ) : (
                <TouchableOpacity onPress={handleResendOtp} disabled={sendingOtpResend} activeOpacity={0.8}>
                  <Text style={styles.resendLink}>{sendingOtpResend ? 'Sending...' : 'Resend code'}</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity onPress={() => setShowOtpModal(false)} activeOpacity={0.8}>
                <Text style={styles.cancelText}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </ScrollView></View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Temporary-password deadline reached after seven calendar days. */}
      <Modal visible={showFirstLoginModal} transparent animationType="fade" onRequestClose={() => {}}>
        <KeyboardAvoidingView style={styles.modalOverlay} behavior={Platform.OS === "ios" ? "padding" : "height"}>
          <View style={[styles.modalCard, { maxWidth: 390 }]}><ScrollView keyboardShouldPersistTaps="handled" bounces={false}>
            <Text style={styles.modalTitle}>Create personal password</Text>
            <Text style={styles.modalSubtitle}>
              Your seven-day temporary password period has ended. Set a personal password to continue using UniVITA.
            </Text>
            <Text style={styles.firstLoginHelp}>New password</Text>
            <View style={styles.firstLoginPasswordRow}>
              <TextInput keyboardAppearance="dark" style={styles.firstLoginPasswordInput}
                secureTextEntry={!showFirstLoginPassword}
                placeholder="Enter new password" placeholderTextColor={colors.placeholder}
                value={firstLoginPassword}
                onChangeText={value => { setFirstLoginPassword(value); setFirstLoginError(''); }}
                autoCapitalize="none" autoCorrect={false} textContentType="newPassword" />
              <TouchableOpacity accessibilityRole="button"
                accessibilityLabel={showFirstLoginPassword ? 'Hide new password' : 'Show new password'}
                onPress={() => setShowFirstLoginPassword(value => !value)}>
                {showFirstLoginPassword ? <EyeOff color={colors.textSecondary} size={20} /> : <Eye color={colors.textSecondary} size={20} />}
              </TouchableOpacity>
            </View>
            <Text style={styles.firstLoginHelp}>Confirm password</Text>
            <View style={styles.firstLoginPasswordRow}>
              <TextInput keyboardAppearance="dark" style={styles.firstLoginPasswordInput}
                secureTextEntry={!showFirstLoginConfirm}
                placeholder="Confirm new password" placeholderTextColor={colors.placeholder}
                value={firstLoginConfirm}
                onChangeText={value => { setFirstLoginConfirm(value); setFirstLoginError(''); }}
                autoCapitalize="none" autoCorrect={false} textContentType="newPassword" />
              <TouchableOpacity accessibilityRole="button"
                accessibilityLabel={showFirstLoginConfirm ? 'Hide confirmation password' : 'Show confirmation password'}
                onPress={() => setShowFirstLoginConfirm(value => !value)}>
                {showFirstLoginConfirm ? <EyeOff color={colors.textSecondary} size={20} /> : <Eye color={colors.textSecondary} size={20} />}
              </TouchableOpacity>
            </View>
            <Text style={styles.firstLoginHelp}>
              Minimum 8 characters, uppercase and lowercase letters, a number, and a special character.
            </Text>
            {!!firstLoginConfirm && firstLoginPassword !== firstLoginConfirm &&
              <Text style={styles.firstLoginError}>Confirmation password does not match.</Text>}
            {!!firstLoginError && <Text style={styles.firstLoginError}>{firstLoginError}</Text>}
            <TouchableOpacity style={[styles.modalButton, firstLoginSaving && styles.buttonDisabled]}
              disabled={firstLoginSaving} onPress={handleFirstLoginPasswordChange}>
              <Text style={styles.modalButtonText}>{firstLoginSaving ? 'Updating...' : 'Set Personal Password'}</Text>
            </TouchableOpacity>
            <TouchableOpacity disabled={firstLoginSaving}
              onPress={() => { setShowFirstLoginModal(false); setFirstLoginToken(''); setFirstLoginPassword(''); setFirstLoginConfirm(''); setFirstLoginError(''); }}
              style={{ marginTop: 16 }}>
              <Text style={styles.cancelText}>Cancel and Return to Log In</Text>
            </TouchableOpacity>
          </ScrollView></View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Password Recovery Modal */}
      <Modal visible={showForgotModal} transparent animationType="fade" onRequestClose={() => closeForgotModal()}>
        <KeyboardAvoidingView style={styles.modalOverlay} behavior={Platform.OS === "ios" ? "padding" : "height"}>
          {renderToast()}

          <View style={styles.modalCard}><ScrollView keyboardShouldPersistTaps="handled" bounces={false}>
            {resetStep === 'email' && (
              <>
                <Text style={styles.modalTitle}>Password Recovery</Text>
                <Text style={styles.modalSubtitle}>Enter your registered instructor email address.</Text>
                <TextInput keyboardAppearance="dark"
                  style={styles.resetInput}
                  placeholder="Enter your Email"
                  placeholderTextColor={colors.placeholder}
                  value={resetEmail}
                  onChangeText={(text) => setResetEmail(text.trim())}
                  autoCapitalize="none"
                  keyboardType="email-address"
                  autoFocus
                />
                <TouchableOpacity style={styles.modalButton} onPress={handleForgotPassword} disabled={resetLoading} activeOpacity={0.8}>
                  <Text style={styles.modalButtonText}>{resetLoading ? 'Sending...' : 'Send Code'}</Text>
                </TouchableOpacity>
              </>
            )}

            {resetStep === 'otp' && (
              <>
                <Text style={styles.modalTitle}>Verify your email</Text>
                <Text style={styles.modalSubtitle}>
                  Enter the 6-digit code sent to <Text style={{ fontFamily: 'Inter_18pt-Bold', color: colors.textPrimary }}>{resetEmail}</Text>.
                </Text>
                <TextInput keyboardAppearance="dark"
                  style={styles.otpInput}
                  placeholder="000000"
                  placeholderTextColor={colors.placeholder}
                  keyboardType="number-pad"
                  maxLength={6}
                  value={resetOtp}
                  onChangeText={setResetOtp}
                  autoFocus
                  textAlign="center"
                />
                <TouchableOpacity style={styles.modalButton} onPress={handleVerifyRecoveryOtp} disabled={resetLoading} activeOpacity={0.8}>
                  <Text style={styles.modalButtonText}>{resetLoading ? 'Validating...' : 'Verify Code'}</Text>
                </TouchableOpacity>

                <View style={styles.modalFooterActions}>
                  {resetTimer > 0 ? (
                    <Text style={styles.timerText}>Resend in {resetTimer}s</Text>
                  ) : (
                    <TouchableOpacity onPress={resendResetOtp} activeOpacity={0.8}>
                      <Text style={styles.resendLink}>Resend code</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </>
            )}

            {resetStep === 'new-password' && (
              <>
                <Text style={styles.modalTitle}>Create new password</Text>
                <Text style={styles.modalSubtitle}>Enter and confirm your new secure password.</Text>
                <TextInput keyboardAppearance="dark"
                  style={styles.resetInput}
                  secureTextEntry
                  placeholder="New password (8+ chars, 1 upper, 1 special)"
                  placeholderTextColor={colors.placeholder}
                  value={resetNewPassword}
                  onChangeText={setResetNewPassword}
                  autoFocus
                />
                <TextInput keyboardAppearance="dark"
                  style={styles.resetInput}
                  secureTextEntry
                  placeholder="Confirm new password"
                  placeholderTextColor={colors.placeholder}
                  value={resetConfirmPassword}
                  onChangeText={setResetConfirmPassword}
                />
                <TouchableOpacity style={styles.modalButton} onPress={handleResetPassword} disabled={resetLoading} activeOpacity={0.8}>
                  <Text style={styles.modalButtonText}>{resetLoading ? 'Updating System...' : 'Update Password'}</Text>
                </TouchableOpacity>
              </>
            )}

            <TouchableOpacity onPress={closeForgotModal} style={{ marginTop: 16 }} activeOpacity={0.8}>
              <Text style={styles.cancelText}>Cancel</Text>
            </TouchableOpacity>
          </ScrollView></View>
        </KeyboardAvoidingView>
      </Modal>
    </SafeAreaView>
  );
}

const getLoginStyles = (layout) => {
  const colors = themeColors.dark;
  const base = responsiveMobileStyles({
  safeArea: { flex: 1, backgroundColor: '#060913' },
  keyboardView: { flex: 1, justifyContent: 'center' },
  containerInner: { width: '100%', maxWidth: 420, alignSelf: 'center', paddingHorizontal: 24 },
  
  toastContainer: {
    position: 'absolute',
    top: 0,
    alignSelf: 'center',
    width: '90%',
    maxWidth: 400,
    flexDirection: 'row',
    alignItems: 'center',
    padding: 18,
    borderRadius: 12,
    zIndex: 999999,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.5,
    shadowRadius: 15,
    elevation: 15, 
  },
  toastText: {
    fontFamily: 'Inter_18pt-Bold',
    color: '#FFF',
    fontSize: 14,
    marginLeft: 12,
    flex: 1,
  },

  header: { alignItems: 'center', marginBottom: 36 },
  brandTitle: { fontFamily: 'Sora_700Bold', fontSize: 36, color: '#FFFFFF', letterSpacing: 1.5, textAlign: 'center' },
  brandSubtitle: { fontFamily: 'Inter_18pt-Regular', fontSize: 15, color: '#94A3B8', marginTop: 6, letterSpacing: 0.5, textAlign: 'center' },
  headerDivider: { width: '85%', height: 1, backgroundColor: '#1E293B', marginTop: 24 },
  
  card: { width: '100%' },
  cardHeaderTitle: { fontFamily: 'Inter_18pt-Bold', fontSize: 22, color: '#FFFFFF', marginBottom: 28, textAlign: 'center', letterSpacing: 1 },
  
  inputGroup: { marginBottom: 20 },
  inputLabel: { fontFamily: 'Inter_18pt-Medium', fontSize: 13, color: '#94A3B8', marginBottom: 8 },
  inputWrapper: { borderWidth: 1, borderColor: '#1E293B', borderRadius: 10, backgroundColor: '#0B132B' },
  input: { fontFamily: 'Inter_18pt-Regular', height: 52, paddingHorizontal: 16, fontSize: 15, color: '#FFFFFF' },
  
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 28, marginTop: 2 },
  checkboxRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  checkboxLabel: { fontFamily: 'Inter_18pt-Medium', color: '#94A3B8', fontSize: 13 },
  
  forgotText: { fontFamily: 'Inter_18pt-Medium', color: '#FFFFFF', fontSize: 13 },
  
  signInButton: { backgroundColor: '#FFFFFF', height: 52, borderRadius: 12, justifyContent: 'center', alignItems: 'center', shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.2, shadowRadius: 8, elevation: 5 },
  signInText: { fontFamily: 'Inter_18pt-Black', color: '#060913', fontSize: 16, letterSpacing: 1 },
  buttonDisabled: { backgroundColor: '#475569', shadowOpacity: 0 },
  
  modalOverlay: { flex: 1, backgroundColor: 'rgba(6, 9, 19, 0.85)', justifyContent: 'center', alignItems: 'center', padding: 20 },
  modalCard: { backgroundColor: '#0B132B', borderWidth: 1, borderColor: '#1E293B', borderRadius: 20, padding: 24, width: '100%', maxWidth: 340, shadowColor: '#000', shadowOffset: { width: 0, height: 10 }, shadowOpacity: 0.4, shadowRadius: 15, elevation: 10 },
  modalTitle: { fontFamily: 'Inter_18pt-Bold', fontSize: 18, color: '#FFFFFF', marginBottom: 8, textAlign: 'center' },
  modalSubtitle: { fontFamily: 'Inter_18pt-Regular', fontSize: 13, color: '#94A3B8', textAlign: 'center', marginBottom: 20, lineHeight: 18 },
  
  otpInput: { width: '100%', height: 52, borderWidth: 1, borderColor: '#1E293B', borderRadius: 12, paddingHorizontal: 16, fontFamily: 'Inter_18pt-Bold', fontSize: 24, letterSpacing: 8, backgroundColor: '#060913', marginBottom: 20, color: '#FFFFFF' },
  firstLoginHelp: { color: '#94A3B8', fontSize: 12, lineHeight: 18, marginBottom: 10 },
  firstLoginError: { color: '#FDA4AF', fontSize: 12, lineHeight: 18, marginBottom: 12 },
  firstLoginPasswordRow: { flexDirection: 'row', alignItems: 'center', width: '100%', borderWidth: 1, borderColor: '#334155', borderRadius: 12, backgroundColor: '#060913', paddingRight: 14, marginBottom: 14 },
  firstLoginPasswordInput: { flex: 1, color: '#FFFFFF', fontSize: 14, height: 48, paddingHorizontal: 14 },
  resetInput: { width: '100%', height: 48, borderWidth: 1, borderColor: '#1E293B', borderRadius: 12, paddingHorizontal: 16, fontFamily: 'Inter_18pt-Regular', fontSize: 14, backgroundColor: '#060913', color: '#FFFFFF', marginBottom: 16 },
  
  modalButton: { backgroundColor: '#FFFFFF', width: '100%', height: 48, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  modalButtonText: { fontFamily: 'Inter_18pt-Bold', color: '#060913', fontSize: 14 },
  
  modalFooterActions: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 16, width: '100%' },
  timerText: { fontFamily: 'Inter_18pt-Medium', fontSize: 13, color: '#94A3B8' },
  resendLink: { fontFamily: 'Inter_18pt-Bold', color: '#FFFFFF', fontSize: 13 },
  cancelText: { fontFamily: 'Inter_18pt-Medium', color: '#94A3B8', fontSize: 13, textAlign: 'center', width: '100%' },
}, layout, 'LoginScreen', colors, false);

  // Screen-local overrides must be applied after the shared responsive styles.
  // Top alignment leaves room for the keyboard and scrolls on short displays.
  const topSpacing = layout.short ? 16 : layout.fontScale > 1.25 ? 24 : Math.max(28, Math.min(64, Math.round(layout.height * 0.07)));
  return StyleSheet.create({
    ...base,
    safeArea: { ...base.safeArea, backgroundColor: colors.background },
    keyboardView: { flex: 1 },
    scrollContent: {
  flexGrow: 1,
  justifyContent: 'center',
  paddingVertical: 24,
},
    containerInner: { ...base.containerInner, width: '100%', maxWidth: 440, paddingTop: 0, paddingHorizontal: layout.width < 360 ? 20 : 24 },
    header: { ...base.header, alignItems: 'center', marginBottom: layout.short ? 18 : 28 },
    brandTitle: { ...base.brandTitle, fontSize: layout.width < 360 ? 30 : 34, textAlign: 'center', letterSpacing: -0.8 },
    brandSubtitle: { ...base.brandSubtitle, fontSize: 14, textAlign: 'center', color: colors.textSecondary, marginTop: 6 },
    headerDivider: { ...base.headerDivider, alignSelf: 'center', width: 36, height: 2, marginTop: 12, backgroundColor: colors.primary },
    cardHeaderTitle: { ...base.cardHeaderTitle, textAlign: 'center', fontSize: 23, fontFamily: 'Inter_18pt-Medium', marginBottom: 22, color: colors.textPrimary },
    inputGroup: { ...base.inputGroup, marginBottom: 16 },
    inputLabel: { ...base.inputLabel, color: colors.textPrimary, fontSize: 13 },
    inputWrapper: { ...base.inputWrapper, backgroundColor: colors.surface, borderColor: '#64748B', borderRadius: 10 },
    input: { ...base.input, color: colors.textPrimary, minHeight: 52, paddingVertical: 12, fontSize: 15 },
    rowBetween: { ...base.rowBetween, flexWrap: 'wrap', gap: 8, marginTop: 0, marginBottom: 12 },
    checkboxRow: { ...base.checkboxRow, minHeight: 48, flexShrink: 1 },
    checkboxLabel: { ...base.checkboxLabel, color: colors.textSecondary, fontSize: 13 },
    forgotButton: { minHeight: 48, justifyContent: 'center', flexShrink: 1, marginLeft: 'auto' },
    forgotText: { ...base.forgotText, color: colors.primary, fontSize: 13 },
    signInButton: { ...base.signInButton, backgroundColor: colors.buttonBg, minHeight: 52, borderRadius: 10 },
    signInText: { ...base.signInText, color: colors.buttonText, fontSize: 15, fontFamily: 'Inter_18pt-Medium' },
    modalOverlay: { ...base.modalOverlay, backgroundColor: colors.overlay },
  });
};
