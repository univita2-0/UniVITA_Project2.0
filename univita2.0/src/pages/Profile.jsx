// Preserve the existing Profile route while using the unified Account workspace.
import React from 'react';
import Settings from './Settings';
import { canAccessRoute, getUserRole } from '../permissions';

export default function Profile() {
  return <Settings readOnly={!canAccessRoute(getUserRole(), 'settings')} />;
}
