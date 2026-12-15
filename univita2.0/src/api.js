/* univita2.0/src/api.js */
import axios from 'axios';

const USE_REMOTE = true; 

const REMOTE_URL = "https://api.univitahct.tech";
const LOCAL_URL = "http://localhost:5000";

export const API_BASE = USE_REMOTE ? `${REMOTE_URL}/api` : `${LOCAL_URL}/api`;

// Limit reads to the API origin/path. Mutations, uploads and explicit deadlines stay unchanged.
axios.interceptors.request.use(config => {
    const method = String(config.method || 'get').toLowerCase();
    const url = String(config.url || '');
    if (method === 'get' && (url === API_BASE || url.startsWith(`${API_BASE}/`)) && !(config.timeout > 0)) {
        config.timeout = 30000;
    }
    return config;
});



axios.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      const url = error.config?.url || '';
      const token = localStorage.getItem('auth_token');

    
      if (!url.includes('/login') && !url.includes('/payroll/unlock')) {
        
        if (token) {
          localStorage.clear();
          if (window.location.pathname !== '/') {
            window.location.href = '/'; 
          } else {
            
            window.location.reload(); 
          }
        }
      }
    }
    return Promise.reject(error);
  }
);

// Apply a deadline only to reads made through this module. Never retry writes.
const fetchWeb = (url, options = {}) => {
    const method = String(options.method || 'GET').toUpperCase();
    if (method !== 'GET' || options.signal || typeof AbortSignal === 'undefined' || typeof AbortSignal.timeout !== 'function') {
        return fetch(url, options);
    }
    return fetch(url, { ...options, signal: AbortSignal.timeout(30000) });
};

// C01–C11 web compatibility: surface the server's human-readable error first.
// Attendance responses may also include a stable `code` for diagnostics.
export const getWebApiErrorMessage = (error, fallback = 'Request failed. Please try again.') => {
    const payload = error?.response?.data;
    if (typeof payload?.message === 'string' && payload.message.trim()) return payload.message;
    if (typeof payload?.error === 'string' && payload.error.trim()) return payload.error;
    if (error?.response?.status === 429) return 'Too many requests. Please try again shortly.';
    if (error?.response?.status === 401) return 'Your session has expired. Please sign in again.';
    if (error?.response?.status >= 500) return 'Server unavailable. Please try again later.';
    if (!error?.response && ['ECONNABORTED', 'ETIMEDOUT'].includes(error?.code)) return 'The server took too long to respond. Check the current status before retrying an operation.';
    if (!error?.response && error?.request) return 'Network connection failed. Please check your internet.';
    return fallback;
};

// Helper to handle JSON parsing safely and prevent dashboard crashes
const handleWebResponse = async (res) => {
    const contentType = res.headers.get("content-type");
    if (contentType && contentType.includes("application/json")) {
        return await res.json();
    } else {
        const errorText = await res.text();
        console.error("Dashboard API Error (Non-JSON):", errorText.substring(0, 200));
        return { 
            success: false, 
            message: "Server connection failed or returned an invalid response.",
            data: [] 
        };
    }
};

// Helper to reliably attach authorization headers
const getWebAuthHeaders = () => {
    const token = localStorage.getItem('auth_token');
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    return headers;
};

// ==========================================
// PASSWORD RESET (Public)
// ==========================================
export const requestPasswordReset = async (email) => {
    try {
        const res = await fetchWeb(`${API_BASE}/auth/forgot-password`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email })
        });
        return await handleWebResponse(res);
    } catch (error) {
        console.error("Forgot Password Error:", error);
        return { success: false, message: "Network error" };
    }
};

export const resetPassword = async (data) => {
    try {
        const res = await fetchWeb(`${API_BASE}/auth/reset-password`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data)
        });
        return await handleWebResponse(res);
    } catch (error) {
        console.error("Reset Password Error:", error);
        return { success: false, message: "Network error" };
    }
};

// ==========================================
// AUTHENTICATION (Public)
// ==========================================
export const login = async (data) => {
    try {
        const res = await fetchWeb(`${API_BASE}/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data)
        });
        return await handleWebResponse(res);
    } catch (error) {
        console.error("Login Error:", error);
        return { success: false, message: "Server connection failed" };
    }
};

// ==========================================
// EMPLOYEE MANAGEMENT (Web Dashboard)
// ==========================================
export const fetchEmployees = async () => {
    try {
        const res = await fetchWeb(`${API_BASE}/employees`, {
            headers: getWebAuthHeaders()
        });
        const data = await handleWebResponse(res);
        return Array.isArray(data) ? data : [];
    } catch (error) {
        console.error("Fetch Employees Error:", error);
        return [];
    }
};

export const addEmployee = async (employeeData) => {
    try {
        const res = await fetchWeb(`${API_BASE}/employees`, {
            method: 'POST',
            headers: getWebAuthHeaders(), 
            body: JSON.stringify(employeeData)
        });
        return await handleWebResponse(res); 
    } catch (error) {
        console.error("Add Employee Error:", error);
        return { success: false, message: "Network error" };
    }
};

export const updateEmployee = async (id, employeeData) => {
    try {
        const res = await fetchWeb(`${API_BASE}/employees/${id}`, {
            method: 'PUT',
            headers: getWebAuthHeaders(),
            body: JSON.stringify(employeeData)
        });
        return await handleWebResponse(res);
    } catch (error) {
        console.error("Update Employee Error:", error);
        return { success: false };
    }
};

export const deleteEmployee = async (id) => {
    try {
        const res = await fetchWeb(`${API_BASE}/employees/${id}`, {
            method: 'DELETE',
            headers: getWebAuthHeaders()
        });
        return await handleWebResponse(res);
    } catch (error) {
        console.error("Delete Employee Error:", error);
        return { success: false };
    }
};

// ==========================================
// ATTENDANCE MANAGEMENT
// ==========================================
export const fetchAttendanceReport = async (date) => {
    try {
        const res = await fetchWeb(`${API_BASE}/attendance-report?date=${date}`, {
            headers: getWebAuthHeaders()
        });
        const data = await handleWebResponse(res);
        return Array.isArray(data) ? data : [];
    } catch (error) {
        console.error("Fetch Attendance Error:", error);
        return [];
    }
};

// ==========================================
// LEAVE REQUESTS (Admin Management)
// ==========================================
export const fetchLeaveRequests = async () => {
    try {
        const res = await fetchWeb(`${API_BASE}/leave-requests/all`, {
            headers: getWebAuthHeaders()
        }); 
        const data = await handleWebResponse(res);
        return Array.isArray(data) ? data : [];
    } catch (error) {
        console.error("Fetch Leave Requests Error:", error);
        return [];
    }
};

export const fetchGroupedLeaveRequests = async () => {
    try {
        const res = await fetchWeb(`${API_BASE}/leave-requests/grouped`, {
            headers: getWebAuthHeaders()
        });
        const data = await handleWebResponse(res);
        return Array.isArray(data) ? data : [];
    } catch (error) {
        console.error("Fetch Grouped Leave Requests Error:", error);
        return [];
    }
};

// src/api.js  (univita2.0)
export const updateLeaveStatus = async (id, status, remarks = "") => {
  try {
    const res = await fetchWeb(`${API_BASE}/leave-requests/${id}/status`, {  
      method: 'PUT',
      headers: getWebAuthHeaders(),
      body: JSON.stringify({ status, admin_remarks: remarks })
    });
    return await handleWebResponse(res);
  } catch (error) {
    console.error("Update Leave Error:", error);
    return { success: false };
  }
};

export const batchUpdateLeaveStatus = async (ids, status, remarks = "") => {
    try {
        const res = await fetchWeb(`${API_BASE}/leave-requests/batch-status`, {
            method: 'PUT',
            headers: getWebAuthHeaders(),
            body: JSON.stringify({ ids, status, admin_remarks: remarks })
        });
        return await handleWebResponse(res);
    } catch (error) {
        console.error("Batch Update Leave Error:", error);
        return { success: false };
    }
};

// ==========================================
// SCHEDULES & EVENTS
// ==========================================
export const fetchAllSchedules = async () => {
    try {
        const res = await fetchWeb(`${API_BASE}/schedules`, {
            headers: getWebAuthHeaders()
        }); 
        const data = await handleWebResponse(res);
        return Array.isArray(data) ? data : [];
    } catch (error) {
        console.error("Fetch Schedules Error:", error);
        return [];
    }
};

export const addSchedule = async (scheduleData) => {
    try {
        const res = await fetchWeb(`${API_BASE}/schedules`, {
            method: 'POST',
            headers: getWebAuthHeaders(),
            body: JSON.stringify(scheduleData)
        });
        return await handleWebResponse(res);
    } catch (error) {
        console.error("Add Schedule Error:", error);
        return { success: false, message: "Network error" };
    }
};

export const fetchEvents = async () => {
    try {
        const res = await fetchWeb(`${API_BASE}/events`, {
            headers: getWebAuthHeaders()
        });
        const data = await handleWebResponse(res);
        return Array.isArray(data) ? data : [];
    } catch (error) {
        console.error("Fetch Events Error:", error);
        return [];
    }
};

export const addEvent = async (eventData) => {
    try {
        const res = await fetchWeb(`${API_BASE}/events`, {
            method: 'POST',
            headers: getWebAuthHeaders(),
            body: JSON.stringify(eventData)
        });
        return await handleWebResponse(res);
    } catch (error) {
        console.error("Add Event Error:", error);
        return { success: false };
    }
};

// ==========================================
// PAYROLL
// ==========================================
export const fetchAttendanceMonthly = async (month, year) => {
    try {
        const res = await fetchWeb(`${API_BASE}/attendance-monthly?month=${month}&year=${year}`, {
            headers: getWebAuthHeaders()
        });
        return await handleWebResponse(res);
    } catch (error) {
        console.error("Fetch Attendance Monthly Error:", error);
        return [];
    }
};

export const finalizePayroll = async (payload) => {
    try {
        const res = await fetchWeb(`${API_BASE}/payroll/finalize`, {
            method: 'POST',
            headers: getWebAuthHeaders(),
            body: JSON.stringify(payload)
        });
        return await handleWebResponse(res);
    } catch (error) {
        console.error("Finalize Payroll Error:", error);
        return { success: false, message: "Network error" };
    }
};

export const runMonthlyPayroll = async (month, year) => {
    try {
        const res = await fetchWeb(`${API_BASE}/payroll/run-monthly`, {
            method: 'POST',
            headers: getWebAuthHeaders(),
            body: JSON.stringify({ month, year })
        });
        return await handleWebResponse(res);
    } catch (error) {
        console.error("Run Monthly Payroll Error:", error);
        return { success: false, message: "Network error" };
    }
};

export const fetchPayrollHistory = async () => {
    try {
        const res = await fetchWeb(`${API_BASE}/payroll/history`, {
            headers: getWebAuthHeaders()
        });
        return await handleWebResponse(res);
    } catch (error) {
        console.error("Fetch Payroll History Error:", error);
        return [];
    }
};

// ==========================================
// LEAVE BALANCES (Admin)
// ==========================================
export const fetchLeaveTypes = async () => {
    try {
        const res = await fetchWeb(`${API_BASE}/leave-types`, {
            headers: getWebAuthHeaders()
        });
        return await handleWebResponse(res);
    } catch (error) {
        console.error("Fetch Leave Types Error:", error);
        return [];
    }
};

export const fetchLeaveBalancesForEmployee = async (userId, year = new Date().getFullYear()) => {
    try {
        const res = await fetchWeb(`${API_BASE}/leave-balances/${userId}?year=${year}`, {
            headers: getWebAuthHeaders()
        });
        return await handleWebResponse(res);
    } catch (error) {
        console.error("Fetch Leave Balances Error:", error);
        return [];
    }
};

export const updateLeaveBalance = async (userId, leaveTypeId, remainingDays, year) => {
    try {
        const res = await fetchWeb(`${API_BASE}/leave-balances/${userId}`, {
            method: 'PUT',
            headers: getWebAuthHeaders(),
            body: JSON.stringify({ leave_type_id: leaveTypeId, remaining_days: remainingDays, year })
        });
        return await handleWebResponse(res);
    } catch (error) {
        console.error("Update Leave Balance Error:", error);
        return { success: false };
    }
};

// ==========================================
// EMERGENCY ALERTS (Admin)
// ==========================================
export const sendEmergencyAlert = async (alertData) => {
    try {
        const res = await fetchWeb(`${API_BASE}/emergency-alerts`, {
            method: 'POST',
            headers: getWebAuthHeaders(),
            body: JSON.stringify(alertData)
        });
        return await handleWebResponse(res);
    } catch (error) {
        console.error("Send Emergency Alert Error:", error);
        return { success: false, message: "Network error" };
    }
};

export const fetchAllEmergencyAlerts = async () => {
    try {
        const res = await fetchWeb(`${API_BASE}/emergency-alerts`, {
            headers: getWebAuthHeaders()
        });
        return await handleWebResponse(res);
    } catch (error) {
        console.error("Fetch Emergency Alerts Error:", error);
        return [];
    }
};

export const fetchActiveAlertsForUser = async (userId) => {
    try {
        const res = await fetchWeb(`${API_BASE}/emergency-alerts/active?userId=${userId}`, {
            headers: getWebAuthHeaders()
        });
        return await handleWebResponse(res);
    } catch (error) {
        console.error("Fetch Active Alerts Error:", error);
        return [];
    }
};

// ==========================================
// OVERTIME REQUESTS (Web Admin)
// ==========================================
export const fetchPendingOvertimeRequests = async () => {
  try {
    const res = await fetchWeb(`${API_BASE}/overtime-requests/pending`, {
      headers: getWebAuthHeaders()
    });
    return await handleWebResponse(res);
  } catch (error) {
    console.error("Fetch Pending Overtime Error:", error);
    return [];
  }
};

export const updateOvertimeStatus = async (id, status) => {
  try {
    const res = await fetchWeb(`${API_BASE}/overtime-requests/${id}/status`, {
      method: 'PUT',
      headers: getWebAuthHeaders(),
      body: JSON.stringify({ status })
    });
    return await handleWebResponse(res);
  } catch (error) {
    console.error("Update Overtime Status Error:", error);
    return { success: false };
  }
};

// ==========================================
// ATTENDANCE CORRECTIONS (Web Admin)
// ==========================================
export const fetchPendingCorrections = async () => {
  try {
    const res = await fetchWeb(`${API_BASE}/attendance/corrections/pending`, {
      headers: getWebAuthHeaders()
    });
    return await handleWebResponse(res);
  } catch (error) {
    console.error("Fetch Pending Corrections Error:", error);
    return [];
  }
};

export const reviewCorrection = async (id, status) => {
  try {
    const res = await fetchWeb(`${API_BASE}/attendance/corrections/${id}/review`, {
      method: 'PUT',
      headers: getWebAuthHeaders(),
      body: JSON.stringify({ status })
    });
    return await handleWebResponse(res);
  } catch (error) {
    console.error("Review Correction Error:", error);
    return { success: false };
  }
};

export const fetchRecentActivity = async (limit = 10) => {
    try {
        const res = await fetchWeb(
            `${API_BASE}/activity/recent?limit=${limit}`,
            {
                method: 'GET',
                headers: getWebAuthHeaders()
            }
        );

        const result = await handleWebResponse(res);

        if (!res.ok) {
            console.error(
                "Fetch Recent Activity Error:",
                result.message || `HTTP ${res.status}`
            );

            return {
                success: false,
                message: result.message || "Failed to load recent activity.",
                data: []
            };
        }

        const activities = Array.isArray(result)
            ? result
            : Array.isArray(result?.data)
                ? result.data
                : Array.isArray(result?.activities)
                    ? result.activities
                    : Array.isArray(result?.data?.activities)
                        ? result.data.activities
                        : [];

        if (
            !Array.isArray(result) &&
            result?.success === false
        ) {
            return {
                success: false,
                message: result.message || "Failed to load recent activity.",
                data: []
            };
        }

        return {
            success: true,
            data: activities
        };
    } catch (error) {
        console.error("Fetch Recent Activity Error:", error);

        return {
            success: false,
            message: "Unable to connect to the server.",
            data: []
        };
    }
};

export const addManualCtoCredit = async (employeeId, creditHours, reason, year = new Date().getFullYear()) => {
  try {
    const res = await fetchWeb(`${API_BASE}/leave-balances/manual-cto`, {
      method: 'POST',
      headers: getWebAuthHeaders(),
      body: JSON.stringify({
        employee_id: employeeId,
        credit_hours: creditHours,
        reason,
        year
      })
    });
    return await handleWebResponse(res);
  } catch (error) {
    console.error("Add Manual CTO Credit Error:", error);
    return { success: false, message: "Network error" };
  }
};

// C12 read-only attendance recovery for HR and Admin dashboards.
export const fetchC12WebRecovery = async (from, to) => {
  const params = new URLSearchParams();
  if (from) params.append('from', from);
  if (to) params.append('to', to);
  const response = await axios.get(`${API_BASE}/attendance/recovery/overview?${params.toString()}`, {
    headers: { Authorization: `Bearer ${localStorage.getItem('auth_token')}` }
  });
  return response.data;
};

// C13.2: Read-only centralized HR recovery queue (same 32-day window as C12).
export const fetchC13RecoveryQueue = async (from, to) => {
  const params = new URLSearchParams({ from, to });
  const response = await axios.get(`${API_BASE}/attendance/recovery/queue?${params.toString()}`, {
    headers: { Authorization: `Bearer ${localStorage.getItem('auth_token')}` }
  });
  return response.data;
};

// C14 notification inbox. Requestor identity is taken from JWT, not query params.
export const fetchC14WebNotifications = async () => {
  const response = await axios.get(`${API_BASE}/attendance/notifications`, {
    headers: { Authorization: `Bearer ${localStorage.getItem('auth_token') || ''}` }
  });
  return response.data;
};
export const markC14WebNotificationRead = async id => {
  const response = await axios.put(`${API_BASE}/attendance/notifications/${encodeURIComponent(id)}/read`, {}, {
    headers: { Authorization: `Bearer ${localStorage.getItem('auth_token') || ''}` }
  });
  return response.data;
};

// Device recovery: admin-only endpoints, authenticated using existing session.
const deviceAdminHeaders = () => ({headers:{Authorization:`Bearer ${localStorage.getItem('auth_token') || ''}`}});
export const fetchDeviceRequestSummary = async (signal) => (await axios.get(`${API_BASE}/admin/mobile-device-requests/summary`, {...deviceAdminHeaders(),signal})).data;
export const fetchDeviceRequests = async (status, page, signal, query = '') => (await axios.get(`${API_BASE}/admin/mobile-device-requests`, {...deviceAdminHeaders(),params:{status,page,q:query},signal})).data;
export const reviewDeviceRequest = async (id, payload) => (await axios.post(`${API_BASE}/admin/mobile-device-requests/${encodeURIComponent(id)}/review`,payload,{...deviceAdminHeaders(),timeout:45000})).data;
