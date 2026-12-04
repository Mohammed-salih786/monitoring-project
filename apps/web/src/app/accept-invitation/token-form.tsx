'use client';

import { useSearchParams } from 'next/navigation';
import AcceptInvitationForm from './form';

export default function InvitationFormWithToken() {
  const token = useSearchParams().get('token') ?? '';
  if (!token) return <p className="form-error" role="alert">This invitation link is missing its token. Ask your Admin to send a new invitation.</p>;
  return <AcceptInvitationForm token={token} />;
}
