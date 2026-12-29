import { create } from 'zustand';

/**
 * Onay bekleyen dosya (modül 71): sunucu `EXPORT_APPROVAL_REQUIRED` deyince `lib/api.js` pencereyi açar, `components/
 * ExportApprovalHost.jsx` çizer. İndirme yarım kalır; onay gelince kişi dosyayı yeniden indirir.
 *
 * @typedef {{ kind: string, resourceId: string, label: string, requestedAt: string | null }} PendingExport
 */

export const useExportApprovalStore = create(() => ({ file: /** @type {PendingExport | null} */ (null) }));

/** @param {PendingExport} file */
export const askExportApproval = (file) => useExportApprovalStore.setState({ file });
export const closeExportApproval = () => useExportApprovalStore.setState({ file: null });
