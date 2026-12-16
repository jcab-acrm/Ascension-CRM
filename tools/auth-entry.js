// Bundled into public/portal/auth.js for the browser (no build step on Netlify).
export {
  getUser, getSettings, login, logout, oauthLogin, handleAuthCallback,
  acceptInvite, requestPasswordRecovery, updateUser, onAuthChange, refreshSession,
} from "@netlify/identity";
