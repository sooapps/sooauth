import type { Metadata } from "next";
import { DashboardPath, DocLink, DocTitle, H2, H3, List, P } from "../../../components/docs-kit";

export const metadata: Metadata = {
  title: "What's new",
  description: "New features and changes in sooauth.",
};

export default function WhatsNewPage() {
  return (
    <article>
      <DocTitle lead="New features and important changes, newest first.">What&apos;s new</DocTitle>

      <H2 id="2026-12">December 2026</H2>

      <H3 id="close-sign-ups">Close sign-ups and add users yourself</H3>
      <P>
        You can now turn off self-service sign-up for a project. The sign-up form disappears from the hosted page and the embed widget, and the API refuses new accounts too: password sign-up, one-time codes and social sign-in. Existing users keep signing in.
      </P>
      <P>
        To give someone access, open <DashboardPath>Users → Add user</DashboardPath> and enter their email. They sign in with a 6-digit code sent to that email, or with a strong password we generate and show you once. <DocLink href="/docs/access-control#add-users">Learn more</DocLink>
      </P>

      <H3 id="pause-sign-ins">Pause all sign-ins</H3>
      <P>
        A new switch stops every sign-in and session refresh for a project, for maintenance, an incident or before launch. Tokens already issued expire within 15 minutes. <DocLink href="/docs/access-control#sign-in-off">Learn more</DocLink>
      </P>

      <H3 id="passkeys">Passkeys for your users</H3>
      <P>
        Turn on passkeys and your users can sign in with Face ID, Touch ID, Windows Hello or a security key. After a normal sign-in, the hosted page offers to add one. <DocLink href="/docs/passkeys">Learn more</DocLink>
      </P>

      <H3 id="security">Security improvements</H3>
      <List>
        <li>Stricter checks on email verification codes and on redirects after sign-in.</li>
        <li>Outgoing requests (webhooks and sign-up field options) can no longer reach private networks.</li>
        <li>Passkey sign-in is now limited to the project the passkey was made for.</li>
      </List>
    </article>
  );
}
