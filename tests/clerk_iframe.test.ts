import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildClerkSsoUrls,
  classifyClerkPostPopupState,
  describeSignUpBlocker,
  detectEmbeddedIframe,
  extractClerkParamsFromReturnUrl,
  findStaleSignUpFields,
  formatClerkAuthError,
  isClerkIdentifierNotFound,
  isClerkPortalOrigin,
  isReturningFromClerkCallback,
  isValidClerkPublishableKey,
  parseMinPasswordLength,
} from '../src/utils/clerkOAuthFlow';

test('isValidClerkPublishableKey validates Clerk pk_test/pk_live formats', () => {
  assert.equal(isValidClerkPublishableKey('pk_test_dG91Y2hpbmctY29sbGllLTQzNTEuY2xlcmsuYWNjb3VudHMuZGV2JA'), true);
  assert.equal(isValidClerkPublishableKey('pk_live_abcdefghijklmnopqrstuv'), true);
  assert.equal(isValidClerkPublishableKey('pk_test_short'), false);
  assert.equal(isValidClerkPublishableKey(''), false);
  assert.equal(isValidClerkPublishableKey(null), false);
});

test('detectEmbeddedIframe handles top-level, iframe, and cross-origin SecurityError', () => {
  const sameObj = {};
  assert.equal(detectEmbeddedIframe({ self: sameObj, top: sameObj }), false);
  assert.equal(detectEmbeddedIframe({ self: {}, top: {} }), true);
  assert.equal(
    detectEmbeddedIframe({
      self: {},
      get top() {
        throw new Error('Blocked cross-origin frame access');
      },
    }),
    true
  );
});

test('isReturningFromClerkCallback recognizes Clerk redirect callback URL parameters', () => {
  assert.equal(isReturningFromClerkCallback('?auth=clerk-callback'), true);
  assert.equal(isReturningFromClerkCallback('?__clerk_created_session=sess_123'), true);
  assert.equal(isReturningFromClerkCallback('?__clerk_status=verified'), true);
  assert.equal(isReturningFromClerkCallback('?auth=signin'), false);
  assert.equal(isReturningFromClerkCallback(''), false);
});

test('buildClerkSsoUrls normalizes trailing slash and returns callback URLs', () => {
  assert.deepEqual(buildClerkSsoUrls('https://example.run.app/'), {
    redirectUrl: 'https://example.run.app/?auth=clerk-callback',
    redirectCallbackUrl: 'https://example.run.app/sso-callback',
  });
});

test('isClerkPortalOrigin recognizes Clerk account portal origins and rejects untrusted origins', () => {
  assert.equal(
    isClerkPortalOrigin('https://touching-collie-4351.accounts.dev', 'touching-collie-4351.clerk.accounts.dev'),
    true
  );
  assert.equal(isClerkPortalOrigin('https://accounts.zerodeposit.in', 'clerk.zerodeposit.in'), true);
  assert.equal(isClerkPortalOrigin('https://evil.example.com', 'touching-collie-4351.clerk.accounts.dev'), false);
  assert.equal(isClerkPortalOrigin('javascript:alert(1)'), false);
});

test('extractClerkParamsFromReturnUrl extracts session and status safely', () => {
  assert.deepEqual(
    extractClerkParamsFromReturnUrl(
      'https://example.run.app/sso-callback?created_session_id=sess_abc&__clerk_status=complete&__clerk_db_jwt=tok'
    ),
    {
      createdSessionId: 'sess_abc',
      status: 'complete',
      hasDbJwt: true,
    }
  );
  assert.deepEqual(extractClerkParamsFromReturnUrl(null), {
    createdSessionId: null,
    status: null,
    hasDbJwt: false,
  });
});

test('classifyClerkPostPopupState handles signed-in, complete, transferable, and existing sessions', () => {
  assert.equal(
    classifyClerkPostPopupState({ isSignedIn: true, signInStatus: 'complete' }),
    'exchange_active_session'
  );
  assert.equal(
    classifyClerkPostPopupState({ isSignedIn: false, signInStatus: 'complete' }),
    'finalize_sign_in'
  );
  assert.equal(
    classifyClerkPostPopupState({
      isSignedIn: false,
      signUpTransferable: true,
    }),
    'transfer_to_sign_in'
  );
  assert.equal(
    classifyClerkPostPopupState({
      isSignedIn: false,
      signInStatus: 'needs_identifier',
      signInTransferable: true,
    }),
    'transfer_to_sign_up'
  );
  assert.equal(
    classifyClerkPostPopupState({ isSignedIn: false, signUpStatus: 'complete' }),
    'finalize_sign_up'
  );
  assert.equal(
    classifyClerkPostPopupState({
      isSignedIn: false,
      signInExistingSessionId: 'sess_123',
    }),
    'activate_existing_session'
  );
  assert.equal(
    classifyClerkPostPopupState({ isSignedIn: false, signInStatus: 'needs_second_factor' }),
    'needs_more_steps'
  );
  assert.equal(
    classifyClerkPostPopupState({ isSignedIn: false }),
    'pending'
  );
});

test('parseMinPasswordLength reads Clerk password settings cleanly with safe default', () => {
  assert.equal(
    parseMinPasswordLength({ userSettings: { passwordSettings: { minLength: 15 } } }),
    15
  );
  assert.equal(
    parseMinPasswordLength({ user_settings: { password_settings: { min_length: 12 } } }),
    12
  );
  assert.equal(parseMinPasswordLength(null), 8);
});

test('findStaleSignUpFields identifies disabled Clerk fields and ignores active/protect fields', () => {
  const env = {
    userSettings: {
      attributes: {
        email_address: { enabled: true, required: true },
        phone_number: { enabled: false, required: false },
        password: { enabled: false, required: false },
        username: { enabled: true, required: true },
      },
    },
  };

  assert.deepEqual(
    findStaleSignUpFields(env, ['phone_number', 'protect_check']),
    ['phone_number']
  );
  assert.deepEqual(
    findStaleSignUpFields(env, ['phone_number', 'password']),
    ['phone_number', 'password']
  );
  assert.deepEqual(
    findStaleSignUpFields(env, ['email_address', 'username', 'protect_check']),
    []
  );
  assert.deepEqual(
    findStaleSignUpFields(
      { user_settings: { attributes: { phoneNumber: { enabled: false, required: false } } } },
      ['phone_number']
    ),
    ['phone_number']
  );
  assert.deepEqual(findStaleSignUpFields(null, ['phone_number']), []);
});

test('isClerkIdentifierNotFound, formatClerkAuthError, and describeSignUpBlocker format Clerk errors cleanly', () => {
  assert.equal(
    isClerkIdentifierNotFound({ errors: [{ code: 'form_identifier_not_found' }] }),
    true
  );
  assert.equal(
    isClerkIdentifierNotFound({ message: "Couldn't find your account." }),
    true
  );
  assert.equal(
    isClerkIdentifierNotFound({ errors: [{ code: 'form_code_incorrect' }] }),
    false
  );
  assert.match(
    formatClerkAuthError({ errors: [{ code: 'form_code_incorrect' }] }, 'Fallback'),
    /Invalid 6-digit verification code/
  );
  assert.match(
    formatClerkAuthError({ errors: [{ code: 'verification_expired' }] }, 'Fallback'),
    /expired/
  );
  assert.equal(
    formatClerkAuthError(
      { errors: [{ code: 'form_password_length_too_short', longMessage: 'Passwords must be 15 characters or more.' }] },
      'Fallback'
    ),
    'Passwords must be 15 characters or more.'
  );
  assert.equal(
    formatClerkAuthError({ message: 'Custom Clerk notice' }, 'Fallback'),
    'Custom Clerk notice'
  );
  assert.equal(
    describeSignUpBlocker({ missingFields: ['protect_check'] }),
    'Could not finish sign-up: missing security verification.'
  );
  assert.equal(
    describeSignUpBlocker({
      externalAccountError: { errors: [{ code: 'external_account_exists' }] },
    }),
    'That Google account is already linked. Please continue with Google Sign-In or Email OTP.'
  );
});

