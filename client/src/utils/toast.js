import { toast as hotToast } from 'react-hot-toast';
import { t } from '../i18n';

export const toast = {
  success: (message) => hotToast.success(t(message)),
  error: (message) => hotToast.error(t(message)),
  loading: (message) => hotToast.loading(t(message)),
  info: (message) => hotToast(t(message), { icon: 'ℹ️' }),
  dismiss: (id) => hotToast.dismiss(id),
};
