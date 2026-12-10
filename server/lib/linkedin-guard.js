const SECURITY_CHALLENGE = /security verification|quick security check|captcha|unusual activity|suspicious activity|automated activity|prove you(?:'re| are) human|verify your identity|not a robot/i;

function isSecurityChallenge(url, text = '') {
  return /\/checkpoint(?:\/|$)/i.test(url) || SECURITY_CHALLENGE.test(text);
}

module.exports = { SECURITY_CHALLENGE, isSecurityChallenge };
