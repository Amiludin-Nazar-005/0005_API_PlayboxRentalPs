const adminMiddleware = (req, res, next) => {
    if (!req.user || req.user.role !== 'admin') {
        return res.status(403).json({
            status: 'error',
            message: 'Akses ditolak. Fitur ini hanya untuk admin'
        });
    }
    next();
};

module.exports = adminMiddleware;
