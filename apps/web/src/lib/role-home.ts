export type WorkspaceRole = 'ADMIN' | 'MANAGER' | 'EMPLOYEE';

export function roleHome(role: WorkspaceRole | string | undefined) {
  if (role === 'ADMIN') return '/admin';
  if (role === 'MANAGER') return '/team';
  return '/employee';
}

