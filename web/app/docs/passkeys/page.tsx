import type { Metadata } from "next";
import { authUrl } from "../../../lib/site";
import { C, Code, DashboardPath, DocLink, DocTitle, H2, List, Note, P, Steps, Table } from "../../../components/docs-kit";

export const metadata: Metadata = {
  title: "Passkeys",
  description: "Let users sign in with Face ID, Touch ID, Windows Hello or a security key.",
};

export default function PasskeysPage() {
  return (
    <article>
      <DocTitle
        lead={
          <>
            Users sign in with their fingerprint, face or device PIN instead of typing a password. Turn it on in <DashboardPath>Sign-in methods → Passkeys</DashboardPath>.
          </>
        }
      >
        Passkeys
      </DocTitle>

      <H2 id="how">How it works</H2>
      <Steps>
        <li>A user signs in once the usual way (password, code or social) on the hosted sign-in page.</li>
        <li>sooauth offers to add a passkey. The browser asks for Face ID, Touch ID, Windows Hello or a security key.</li>
        <li>Next time, the user enters their email and taps <strong>Sign in with a passkey</strong>. No password and no code.</li>
      </Steps>
      <P>The user can skip the offer. It isn&apos;t shown again in that browser session.</P>

      <H2 id="scope">Where passkeys work</H2>
      <List>
        <li>A passkey belongs to one project. A passkey made for one app can&apos;t sign in to another app, or to the sooauth dashboard.</li>
        <li>Passkeys are bound to the sooauth sign-in domain (<C>{new URL(authUrl).host}</C>), so they work on the <DocLink href="/docs/integrate-oidc">hosted page</DocLink> and through the API from any site.</li>
        <li>Custom sign-in domains are not supported yet.</li>
        <li>When <DocLink href="/docs/access-control">sign-ins are off</DocLink>, passkey sign-in is refused too.</li>
      </List>
      <Note>A passkey proves the user has the device and unlocked it, so <DocLink href="/docs/two-factor">two-step verification</DocLink> is not asked after a passkey sign-in.</Note>

      <H2 id="api">API for custom UIs</H2>
      <P>
        Passkeys need the browser&apos;s WebAuthn API (<C>navigator.credentials</C>). The options contain base64url strings: convert <C>challenge</C> and each <C>allowCredentials[].id</C> to an <C>ArrayBuffer</C> before calling <C>navigator.credentials.get</C>, and encode the result&apos;s buffers back to base64url.
      </P>
      <Code title="1. Start">{`POST ${authUrl}/auth/passkey/sign-in/begin
Content-Type: application/json

{ "client_id": "app_123", "email": "ada@example.com" }

200 { "publicKey": { "challenge": "…", "allowCredentials": [ … ], … }, "state": "…" }`}</Code>
      <Code title="2. Finish">{`POST ${authUrl}/auth/passkey/sign-in/finish
Content-Type: application/json

{ "client_id": "app_123", "state": "…", "response": { …PublicKeyCredential as JSON… } }

200 { "access_token": "…", "refresh_token": "…", "expires_in": 900, "token_type": "Bearer" }`}</Code>
      <Table
        head={["Error", "Status", "Meaning"]}
        rows={[
          [<C key="1">passkeys_disabled</C>, "403", "Passkeys are off for this project."],
          [<C key="2">sign_in_disabled</C>, "403", "Sign-ins are off for this project."],
          [<C key="3">invalid_credentials</C>, "401", "No user with a passkey for that email in this project."],
          [<C key="4">passkey_finish_failed</C>, "401", "The browser's answer didn't verify, or the attempt expired. Start again."],
          [<C key="5">user_disabled</C>, "403", "The user is disabled."],
        ]}
      />
      <P>
        Adding a passkey (<C>/auth/passkey/register/begin</C> and <C>/finish</C>) happens on the hosted page, signed in to the project.
      </P>
    </article>
  );
}
