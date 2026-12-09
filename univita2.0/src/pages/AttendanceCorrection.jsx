// Compatibility wrapper for retired direct-edit page. No attendance write capability.
import React from 'react';
import EmployeeRequests from './EmployeeRequests';
export default function AttendanceCorrection() {
  return <EmployeeRequests initialTab="correction" initialView="pending" />;
}
