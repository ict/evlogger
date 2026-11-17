import { t } from '../i18n.js';

export default function Badge({ type }) {
  return <span className={`badge badge-${type.toLowerCase()}`}>{t(type)}</span>;
}
