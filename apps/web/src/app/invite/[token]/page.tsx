import { ZeroDepositClientApp } from '@/components/ZeroDepositClientApp';

export default async function InvitePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  return <ZeroDepositClientApp initialInviteToken={token} />;
}
