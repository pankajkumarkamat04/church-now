const User = require('../models/User');
const { verifyToken } = require('../utils/token');
const { syncMemberActiveStatusByPayments } = require('../utils/memberPaymentActivity');

async function authenticate(req, res, next) {
  try {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      return res.status(401).json({ message: 'Authentication required' });
    }
    const token = header.slice(7);
    const decoded = verifyToken(token);
    const user = await User.findById(decoded.sub);
    if (!user) {
      return res.status(401).json({
        message:
          'Invalid or inactive user. If you just restored a backup, sign out and sign in again with an account from that backup.',
      });
    }
    await syncMemberActiveStatusByPayments(user);
    // System SUPERADMIN must always reach Backup & Restore (even if marked inactive).
    if (!user.isActive && user.role !== 'SUPERADMIN') {
      return res.status(401).json({ message: 'Invalid or inactive user' });
    }
    req.user = user;
    req.tokenPayload = decoded;
    next();
  } catch {
    return res.status(401).json({ message: 'Invalid or expired token' });
  }
}

module.exports = { authenticate };
