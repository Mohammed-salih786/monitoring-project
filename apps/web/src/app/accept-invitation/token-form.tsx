'use client';

import { useSearchParams } from 'next/navigation';
import AcceptInvitationForm from './form';

export default function InvitationFormWithToken() {
  const token = useSearchParams().get('token') ?? '';
  return <AcceptInvitationForm token={token} />;
}
