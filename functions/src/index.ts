// Entry point Cloud Functions — xem implementation_plan.md mục 5 để biết
// vai trò từng hàm và file client sẽ gọi tới nó.
export { resolveSession, requestAccess, demoteExpiredUsers } from './session';
export { adminUpdateUser, listManagedUsers, deleteExpiredUsers } from './admin';
export { getApprovalSettings, updateApprovalSettings } from './approvalSettings';
export { generateWithGemini, parseSalarySlipWithGemini } from './gemini';
export { stickerRegister, stickerResolveSession, stickerAdminUpdateUser, stickerStaffAuth } from './stickerEvent';
export { lineBotWebhook } from './lineBotWebhook';
export { lineBotFindWarehouseBot } from './lineBotScope';
export { lineBotUserSchedules } from './lineBotScheduler';

export { pwaHandoffStore, pwaHandoffClaim } from './pwaHandoff';
