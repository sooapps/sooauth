import type { Metadata } from "next";
import { authUrl } from "../../../lib/site";
import { C, Code, DashboardPath, DocLink, DocTitle, H2, H3, List, Note, P, Steps, Table } from "../../../components/docs-kit";

export const metadata: Metadata = {
  title: "Email verification",
  description: "Require new users to confirm their email by link or 6-digit code, resend the email, and fix emails that do not arrive.",
};

export default function EmailVerificationPage() {
  return (
    <article>
      <DocTitle lead={<>Make new users prove they own their email before they can sign in. Turn it on per project in <DashboardPath>Dashboard → Passwords &amp; verification</DashboardPath>. The hosted sign-in page handles everything; custom UIs use the endpoints below.</>}>
        Email verification
      </DocTitle>

      <H2 id="how-it-works">How it works</H2>
      <Steps>
        <li>A user signs up with an email and password.</li>
        <li>sooauth creates the account as unverified and sends a verification email with a link, a 6-digit code or both.</li>
        <li>Until they verify, password sign-in returns <C>403 email_not_verified</C>.</li>
        <li>The user opens the link or enters the code. The email is marked verified and they continue to your app.</li>
      </Steps>
      <P>Users who sign in with a <DocLink href="/docs/otp">one-time code</DocLink> are verified automatically, because receiving the code already proves they own the inbox.</P>

      <H2 id="enable">Turn it on</H2>
      <P>In <DashboardPath>Passwords &amp; verification</DashboardPath> enable <strong>Require email verification</strong> and pick how the email proves ownership:</P>
      <Table
        head={["Delivery", "The email contains", "Use when"]}
        rows={[
          [<C key="l">link</C>, "A button that opens sooauth and verifies the address.", "Default. Works with the hosted page and most custom UIs."],
          [<C key="c">code</C>, "A 6-digit code the user types into your app.", "Native apps, or flows where leaving the app is awkward."],
          [<C key="b">both</C>, "The button and the code.", "Let the user choose."],
        ]}
      />
      <P>Custom UIs read the active setting from <C>email_verify_required</C> and <C>email_verify_delivery</C> in <DocLink href="/docs/custom-auth-ui">widget config</DocLink>.</P>

      <H2 id="hosted-page">With the hosted sign-in page</H2>
      <P>If you use <DocLink href="/docs/integrate-oidc">OIDC with the hosted page</DocLink>, there is nothing to build:</P>
      <List>
        <li>After sign-up the user sees “Check your email to verify”.</li>
        <li>Signing in before verifying shows an error and a <strong>Resend verification email</strong> button.</li>
        <li>The link in the email returns the user to the same sign-in, so the OIDC flow continues to your <C>redirect_uri</C>.</li>
      </List>

      <H2 id="custom-ui">With a custom UI</H2>

      <H3 id="sign-up">Sign up</H3>
      <P>Always send <C>client_id</C>. It makes the user an end user of your project instead of a sooauth dashboard account.</P>
      <Code title="POST /auth/sign-up">{`POST ${authUrl}/auth/sign-up
Content-Type: application/json

{
  "email": "user@example.com",
  "password": "…",
  "client_id": "app_your_client_id",
  "return_to": "https://yourapp.com/login"
}`}</Code>
      <P>Then show a “check your email” screen, with a code input if delivery is <C>code</C> or <C>both</C>.</P>

      <H3 id="verify-link">Verify by link</H3>
      <P>
        The email links to <C>{`${authUrl}/auth/verify?token=…&client_id=…&return_to=…`}</C>. After verifying, sooauth redirects to <C>return_to</C> with <C>?email_verified=1</C>. Show a success message there; it is not an error.
      </P>
      <Table
        head={["return_to is…", "The user lands on"]}
        rows={[
          ["A URL on one of your redirect URI hosts", "That URL."],
          [<><C key="a">/oauth/authorize?client_id=…</C> for the same client</>, "The OIDC flow, which continues to your app."],
          ["Missing or not allowed", <>Your first redirect URI containing <C key="l">/login</C>, else a confirmation page on sooauth. OIDC callback URLs are never used as a default.</>],
        ]}
      />

      <H3 id="verify-code">Verify by code</H3>
      <Code title="POST /auth/verify-code">{`POST ${authUrl}/auth/verify-code
Content-Type: application/json

{ "email": "user@example.com", "code": "123456", "client_id": "app_your_client_id" }

// 200: email verified and the user is signed in
{ "message": "Email verified. You are signed in.", "access_token": "…", "email": "…", "expires_in": 900 }`}</Code>

      <H3 id="resend">Resend the email</H3>
      <Code title="POST /auth/resend-verification">{`POST ${authUrl}/auth/resend-verification
Content-Type: application/json

{ "email": "user@example.com", "client_id": "app_your_client_id", "return_to": "https://yourapp.com/login" }

// 200, whether or not the account exists
{ "message": "If your account is unverified, we sent a new verification message." }`}</Code>
      <Note tone="warn">
        <strong>Always send <C>client_id</C>.</strong> Without it, sooauth looks only for dashboard accounts. A project user is not found, nothing is sent, and the response is still <C>200</C>, because it never reveals whether an email is registered. The server logs <C>verification resend skipped scope=platform user_found=false</C>.
      </Note>
      <List>
        <li>A resend replaces earlier links and codes; only the newest email works.</li>
        <li>Links and codes expire after 24 hours.</li>
        <li>Limits: 5 resends per minute per IP and 3 per minute per email address, then <C>429 rate_limited</C>.</li>
      </List>

      <H3 id="errors">Error codes</H3>
      <Table
        head={["Error", "Status", "Meaning"]}
        rows={[
          [<C key="1">email_not_verified</C>, "403", "Sign-in before verifying. Offer to resend."],
          [<C key="2">invalid_code</C>, "400 / 403", "Wrong or expired code."],
          [<C key="3">rate_limited</C>, "429", "Too many resends or code attempts. Wait a minute."],
          [<C key="4">email_delivery_failed</C>, "503", "The email could not be handed to the mail server. On sign-up the unverified account is removed, so the user can try again with the same email."],
          [<C key="5">invalid_client</C>, "400", <>Unknown <C key="c">client_id</C>.</>],
        ]}
      />

      <H2 id="sending">How emails are sent</H2>
      <P>
        Verification emails use your project name as the sender name and the user’s language. By default they go out through the platform mailer. To send from your own domain, set a provider in <DashboardPath>Dashboard → Email</DashboardPath>: SMTP, Resend, Postmark or Amazon SES, and use <strong>Send test email</strong> to check it.
      </P>
      <P>
        Self-hosted installs configure the platform mailer with <C>SMTP_HOST</C>, <C>SMTP_PORT</C>, <C>SMTP_USER</C>, <C>SMTP_PASSWORD</C> and <C>SMTP_FROM</C>. See <DocLink href="/docs/self-host">Self-host Sooauth</DocLink>.
      </P>

      <H2 id="troubleshooting">Emails not arriving</H2>
      <P>Work through these in order. Each send writes one line to the sooauth server log.</P>

      <H3 id="check-logs">1. Check the server log</H3>
      <Table
        head={["Log line", "What it means", "What to do"]}
        rows={[
          [<C key="1">verification resend skipped</C>, <>No email was sent. <C key="u">user_found=false</C> means no matching user; <C key="p">scope=platform</C> means the request had no <C key="c">client_id</C>.</>, <>Send <C key="c2">client_id</C>. Check the user exists in this project and is not already verified.</>],
          [<C key="2">email send failed</C>, "The mail server or provider rejected the connection or the message.", <>Read <C key="e">err</C>: wrong host or port, bad credentials or TLS mode. Fix it in <DashboardPath>Dashboard → Email</DashboardPath> or the <C key="s">SMTP_*</C> settings.</>],
          [<C key="3">email handed to provider</C>, "sooauth’s part is done. The provider accepted the message.", "Continue with the steps below."],
          ["No line at all", "The request never reached the send step, for example an older sooauth version.", "Upgrade, then check the request in the browser network tab."],
        ]}
      />

      <H3 id="bounces">2. Check the sender mailbox for bounces</H3>
      <P>
        If a provider accepts the message but delivery fails later, a bounce goes to the sender address, not to sooauth. A bounce such as <C>550 5.7.1 [CS] Message blocked</C> means an outbound spam filter on the SMTP relay blocked it. This is common with shared hosting mail servers. Mark it as not spam with the relay, ask your host to allowlist you, or switch to a transactional provider (Resend, Postmark, SES) in <DashboardPath>Dashboard → Email</DashboardPath>.
      </P>

      <H3 id="dns">3. Check your domain’s DNS</H3>
      <P>Receiving servers check that the sending server may send for the domain in the From address:</P>
      <List>
        <li><strong>SPF</strong>: a TXT record that includes your provider.</li>
        <li><strong>DKIM</strong>: the signing key record your provider gives you.</li>
        <li><strong>DMARC</strong>: a TXT record at <C>_dmarc.yourdomain.com</C>; start with <C>p=none</C>.</li>
      </List>

      <H3 id="spam-folder">4. Check the user’s spam folder</H3>
      <P>Delivered mail can still land in spam, especially from a new domain. Correct SPF, DKIM and DMARC records help most over time.</P>

      <List>
        <li>Endpoints for custom UIs: <DocLink href="/docs/custom-auth-ui">Custom auth UI</DocLink></li>
        <li>Password rules on the same settings page: <DocLink href="/docs/sign-in-methods#password-and-verification">Sign-in methods</DocLink></li>
      </List>
    </article>
  );
}
