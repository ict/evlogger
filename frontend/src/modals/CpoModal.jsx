import { useEffect, useState } from 'react';
import Modal from '../components/Modal.jsx';
import { fmtEur, parseMoney } from '../format.js';
import { t } from '../i18n.js';

export default function CpoModal({ open, onClose, onSaved, cpo, api, toast }) {
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (open) {
      setName(cpo?.name || '');
      setPrice(cpo ? fmtEur(cpo.default_price) : '');
      setErr('');
    }
  }, [open, cpo]);

  const submit = async () => {
    if (!name.trim()) { setErr(t('Name is required.')); return; }
    const default_price = parseMoney(price);
    if (default_price == null) { setErr(t('Default price is required.')); return; }
    setSaving(true); setErr('');
    try {
      const payload = { name: name.trim(), default_price };
      if (cpo) await api.updateCpo(cpo.id, payload);
      else await api.createCpo(payload);
      toast(t('CPO saved!'), 'success');
      onSaved();
    } catch (e) { setErr(e.message); }
    setSaving(false);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={cpo ? t('Edit CPO') : t('New CPO')}
      footer={(
        <>
          <button className="btn btn-ghost" onClick={onClose}>{t('Cancel')}</button>
          <button className="btn btn-primary" onClick={submit} disabled={saving}>{saving ? t('Saving…') : t('Save CPO')}</button>
        </>
      )}
    >
      {err && <div style={{ background: 'var(--danger-bg)', border: '1px solid var(--danger-border)', borderRadius: 8, padding: '9px 13px', fontSize: 13, color: 'var(--red)', marginBottom: 14 }}>{err}</div>}
      <div className="form-group">
        <label className="form-label">{t('CPO Name')}</label>
        <input type="text" className="form-input" placeholder={t('e.g. Ionity, EnBW')} value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div className="form-group">
        <label className="form-label">{t('Default price per kWh (€)')}</label>
        <input type="number" className="form-input" placeholder={t('e.g. 0.49')} step="0.001" min="0" value={price} onChange={(e) => setPrice(e.target.value)} />
        <p className="form-hint">{t('Used when no price is specified at charging time.')}</p>
      </div>
    </Modal>
  );
}
