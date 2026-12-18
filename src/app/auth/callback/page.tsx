import { EmailLink } from '../confirm/EmailLink';

export const metadata = { title: 'Signing in' };

/** Older ?code= links arrive here; same handling as /auth/confirm. */
export default function CallbackPage() {
  return <EmailLink />;
}
