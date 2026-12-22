import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildClerkSsoUrls,
  classifyClerkPostPopupState,
  detectEmbeddedIframe,
  isValidClerkPublishableKey,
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

test('buildClerkSsoUrls normalizes trailing slash and returns callback URLs', () => {
  assert.deepEqual(buildClerkSsoUrls('https://example.run.app/'), {
    redirectUrl: 'https://example.run.app/?auth=clerk-callback',
    redirectCallbackUrl: 'https://example.run.app/sso-callback',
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
