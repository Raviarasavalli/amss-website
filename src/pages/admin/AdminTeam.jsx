import React, { useState, useEffect, useCallback } from 'react';
import { Plus, Pencil, Trash2, X, RefreshCw, Upload, Search } from 'lucide-react';
import AdminLayout from '../../components/admin/AdminLayout';
import ConfirmDialog from '../../components/admin/ConfirmDialog';
import { logoImg, teamImages } from '../../assets/images';
import {
  fetchTeamMembers,
  createTeamMember,
  updateTeamMember,
  deleteTeamMember,
  uploadImageToCloudinary,
} from '../../services/api';

const EMPTY_FORM = {
  name: '',
  designation: '',
  bio: '',
  image: '',
  badge: '',
  isFounder: false,
  status: 'active',
  displayOrder: 0,
};

function AdminTeam() {
  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadStatus, setUploadStatus] = useState(null);

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const handleImageUpload = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setFormError('');
    setUploadingImage(true);
    setUploadStatus({ type: 'info', text: 'Uploading photo...' });
    try {
      const url = await uploadImageToCloudinary(file, 'team');
      setForm((prev) => ({ ...prev, image: url }));
      setUploadStatus({
        type: 'success',
        text: 'Photo uploaded to Cloudinary. Tap Save to apply.',
      });
    } catch (err) {
      const msg = err?.message || 'Failed to upload image.';
      setUploadStatus({ type: 'error', text: msg });
      setFormError(msg);
    } finally {
      setUploadingImage(false);
    }
  };

  useEffect(() => {
    document.title = 'Manage Team | AMSS Admin';
  }, []);

  const loadMembers = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await fetchTeamMembers();
      setMembers(data);
    } catch (err) {
      setError(err?.message || 'Failed to load team members.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMembers();
  }, [loadMembers]);

  const openCreateModal = () => {
    setEditingItem(null);
    setForm({ ...EMPTY_FORM, displayOrder: members.length });
    setFormError('');
    setUploadStatus(null);
    setModalOpen(true);
  };

  const openEditModal = (member) => {
    setEditingItem(member);
    setForm({
      name: member.name || '',
      designation: member.designation || member.role || '',
      bio: member.bio || '',
      image: member.image || '',
      badge: member.badge || '',
      isFounder: Boolean(member.isFounder),
      status: member.status || 'active',
      displayOrder: typeof member.displayOrder === 'number' ? member.displayOrder : 0,
    });
    setFormError('');
    setUploadStatus(null);
    setModalOpen(true);
  };

  const closeModal = () => {
    if (saving || uploadingImage) return;
    setModalOpen(false);
    setEditingItem(null);
    setFormError('');
    setUploadStatus(null);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError('');
    setNotice('');

    if (!form.name.trim()) {
      setFormError('Member name is required.');
      return;
    }
    if (!form.designation.trim()) {
      setFormError('Designation / role is required.');
      return;
    }

    const payload = {
      name: form.name.trim(),
      designation: form.designation.trim(),
      role: form.designation.trim(),
      bio: form.bio.trim(),
      image: form.image.trim(),
      badge: form.badge.trim(),
      isFounder: Boolean(form.isFounder),
      status: form.status === 'inactive' ? 'inactive' : 'active',
      displayOrder: Number(form.displayOrder) || 0,
    };

    setSaving(true);
    try {
      if (editingItem) {
        await updateTeamMember(editingItem.id, payload);
        setNotice(`Updated team member "${payload.name}".`);
      } else {
        await createTeamMember(payload);
        setNotice(`Added team member "${payload.name}".`);
      }
      setModalOpen(false);
      setEditingItem(null);
      await loadMembers();
    } catch (err) {
      setFormError(err?.message || 'Unable to save team member.');
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setError('');
    setNotice('');
    try {
      await deleteTeamMember(deleteTarget.id);
      setNotice(`Removed team member "${deleteTarget.name}".`);
      setDeleteTarget(null);
      await loadMembers();
    } catch (err) {
      setError(err?.message || 'Failed to delete team member.');
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredMembers = normalizedQuery
    ? members.filter((m) =>
        [m.name, m.designation, m.role, m.badge, m.bio, m.id]
          .filter(Boolean)
          .some((val) => String(val).toLowerCase().includes(normalizedQuery))
      )
    : members;

  return (
    <AdminLayout title="Manage Team Members">
      {error && (
        <div className="admin-alert admin-alert--error" role="alert">
          <span>{error}</span>
          <button
            type="button"
            className="admin-btn admin-btn--secondary admin-btn--sm"
            onClick={loadMembers}
          >
            <RefreshCw size={14} aria-hidden="true" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {notice && (
        <div className="admin-alert admin-alert--success" role="status">
          <span>{notice}</span>
          <button
            type="button"
            className="admin-icon-btn"
            onClick={() => setNotice('')}
            aria-label="Dismiss message"
          >
            <X size={16} />
          </button>
        </div>
      )}

      <div className="admin-panel">
        <div className="admin-panel__header">
          <h2 className="admin-panel__title">
            Team Members ({normalizedQuery ? `${filteredMembers.length} of ${members.length}` : members.length})
          </h2>
          <button
            type="button"
            className="admin-btn admin-btn--primary"
            onClick={openCreateModal}
          >
            <Plus size={16} aria-hidden="true" />
            <span>Add Team Member</span>
          </button>
        </div>

        {!loading && members.length > 0 && (
          <div style={{ position: 'relative', marginBottom: '16px', maxWidth: '380px' }}>
            <Search
              size={16}
              aria-hidden="true"
              style={{
                position: 'absolute',
                left: '12px',
                top: '50%',
                transform: 'translateY(-50%)',
                color: '#6b7280',
                pointerEvents: 'none',
              }}
            />
            <input
              type="search"
              className="admin-input"
              placeholder="Search by name, role, or badge..."
              aria-label="Search team members"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{ paddingLeft: '36px', paddingRight: searchQuery ? '34px' : '12px' }}
            />
            {searchQuery && (
              <button
                type="button"
                className="admin-icon-btn"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                style={{
                  position: 'absolute',
                  right: '6px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                }}
              >
                <X size={15} />
              </button>
            )}
          </div>
        )}

        {loading ? (
          <div className="admin-loading">Loading team members...</div>
        ) : members.length === 0 ? (
          <div className="admin-empty">
            No team members found. Click "Add Team Member" to add the first member.
          </div>
        ) : filteredMembers.length === 0 ? (
          <div className="admin-empty">
            No team members match "{searchQuery}".
          </div>
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Photo</th>
                  <th>Name</th>
                  <th>Designation</th>
                  <th>Status</th>
                  <th>Order</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredMembers.map((member) => {
                  const thumb = member.image || teamImages[member.id] || logoImg;
                  return (
                    <tr key={member.id}>
                      <td>
                        <img
                          src={thumb}
                          alt={member.name}
                          className="admin-thumb"
                          onError={(e) => {
                            e.currentTarget.onerror = null;
                            e.currentTarget.src = logoImg;
                          }}
                        />
                      </td>
                      <td>
                        <strong>{member.name}</strong>
                        {member.isFounder && (
                          <div className="admin-help">Founder</div>
                        )}
                      </td>
                      <td>{member.designation || member.role}</td>
                      <td>
                        <span
                          className={`admin-badge ${
                            member.status === 'inactive' ? 'admin-badge--muted' : ''
                          }`}
                        >
                          {member.status || 'active'}
                        </span>
                      </td>
                      <td>{member.displayOrder ?? 0}</td>
                      <td>
                        <div className="admin-actions-cell">
                          <button
                            type="button"
                            className="admin-btn admin-btn--secondary admin-btn--sm"
                            onClick={() => openEditModal(member)}
                            aria-label={`Edit ${member.name}`}
                          >
                            <Pencil size={14} aria-hidden="true" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            className="admin-btn admin-btn--danger admin-btn--sm"
                            onClick={() => setDeleteTarget(member)}
                            aria-label={`Delete ${member.name}`}
                          >
                            <Trash2 size={14} aria-hidden="true" />
                            <span>Delete</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {modalOpen && (
        <div
          className="admin-modal-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="team-modal-title"
          onClick={closeModal}
        >
          <div className="admin-modal" onClick={(e) => e.stopPropagation()}>
            <div className="admin-modal__header">
              <h2 id="team-modal-title" className="admin-modal__title">
                {editingItem ? 'Edit Team Member' : 'Add Team Member'}
              </h2>
              <button
                type="button"
                className="admin-icon-btn"
                onClick={closeModal}
                aria-label="Close modal"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSubmit} noValidate>
              <div className="admin-modal__body">
                {formError && (
                  <div className="admin-alert admin-alert--error" role="alert">
                    <span>{formError}</span>
                  </div>
                )}

                <div className="admin-form-grid">
                  <div className="admin-form-group">
                    <label htmlFor="tm-name" className="admin-label">
                      Member Name *
                    </label>
                    <input
                      id="tm-name"
                      type="text"
                      className="admin-input"
                      value={form.name}
                      onChange={(e) => setForm({ ...form, name: e.target.value })}
                      required
                    />
                  </div>

                  <div className="admin-form-group">
                    <label htmlFor="tm-designation" className="admin-label">
                      Designation / Role *
                    </label>
                    <input
                      id="tm-designation"
                      type="text"
                      className="admin-input"
                      placeholder="e.g. Executive Volunteer"
                      value={form.designation}
                      onChange={(e) => setForm({ ...form, designation: e.target.value })}
                      required
                    />
                  </div>

                  <div className="admin-form-group admin-form-group--full">
                    <label htmlFor="tm-bio" className="admin-label">
                      Description / Introduction
                    </label>
                    <textarea
                      id="tm-bio"
                      className="admin-textarea"
                      value={form.bio}
                      onChange={(e) => setForm({ ...form, bio: e.target.value })}
                    />
                  </div>

                  <div className="admin-form-group admin-form-group--full">
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                      <label htmlFor="tm-image" className="admin-label">
                        Image Path or URL
                      </label>
                      <label
                        className="admin-btn admin-btn--secondary admin-btn--sm"
                        style={{ cursor: uploadingImage ? 'not-allowed' : 'pointer', opacity: uploadingImage ? 0.6 : 1 }}
                      >
                        <Upload size={14} aria-hidden="true" />
                        <span>{uploadingImage ? 'Uploading...' : 'Upload Photo'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleImageUpload}
                          disabled={uploadingImage || saving}
                          style={{ display: 'none' }}
                        />
                      </label>
                    </div>
                    <input
                      id="tm-image"
                      type="text"
                      className="admin-input"
                      placeholder="/images/team/member.jpg or https://..."
                      value={form.image}
                      onChange={(e) => setForm({ ...form, image: e.target.value })}
                    />
                    {uploadStatus && (
                      <div
                        className={`admin-alert ${
                          uploadStatus.type === 'error'
                            ? 'admin-alert--error'
                            : 'admin-alert--success'
                        }`}
                        style={{ marginTop: '8px', marginBottom: 0, padding: '8px 12px' }}
                        role="status"
                      >
                        <span>{uploadStatus.text}</span>
                      </div>
                    )}
                    {form.image && (
                      <img
                        src={form.image}
                        alt="Team member preview"
                        className="admin-thumb"
                        style={{ marginTop: '8px' }}
                        onError={(e) => {
                          e.currentTarget.onerror = null;
                          e.currentTarget.src = logoImg;
                        }}
                      />
                    )}
                    <span className="admin-help">
                      Click <strong>Upload Photo</strong> to upload directly to Cloudinary, or
                      leave blank to keep existing bundled photo / default AMSS logo.
                    </span>
                  </div>

                  <div className="admin-form-group">
                    <label htmlFor="tm-badge" className="admin-label">
                      Badge
                    </label>
                    <input
                      id="tm-badge"
                      type="text"
                      className="admin-input"
                      placeholder="e.g. Executive Member"
                      value={form.badge}
                      onChange={(e) => setForm({ ...form, badge: e.target.value })}
                    />
                  </div>

                  <div className="admin-form-group">
                    <label htmlFor="tm-order" className="admin-label">
                      Display Order
                    </label>
                    <input
                      id="tm-order"
                      type="number"
                      className="admin-input"
                      value={form.displayOrder}
                      onChange={(e) => setForm({ ...form, displayOrder: e.target.value })}
                    />
                  </div>

                  <div className="admin-form-group">
                    <label htmlFor="tm-status" className="admin-label">
                      Status
                    </label>
                    <select
                      id="tm-status"
                      className="admin-select"
                      value={form.status}
                      onChange={(e) => setForm({ ...form, status: e.target.value })}
                    >
                      <option value="active">Active</option>
                      <option value="inactive">Inactive</option>
                    </select>
                  </div>

                  <div className="admin-form-group" style={{ justifyContent: 'center' }}>
                    <label className="admin-checkbox-label">
                      <input
                        type="checkbox"
                        checked={form.isFounder}
                        onChange={(e) => setForm({ ...form, isFounder: e.target.checked })}
                      />
                      <span>Founder</span>
                    </label>
                  </div>
                </div>
              </div>

              <div className="admin-modal__footer">
                <button
                  type="button"
                  className="admin-btn admin-btn--secondary"
                  onClick={closeModal}
                  disabled={saving || uploadingImage}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="admin-btn admin-btn--primary"
                  disabled={saving || uploadingImage}
                >
                  {uploadingImage
                    ? 'Uploading Photo...'
                    : saving
                      ? 'Saving...'
                      : editingItem
                        ? 'Save Changes'
                        : 'Add Member'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Remove Team Member"
        message={
          deleteTarget
            ? `Are you sure you want to remove "${deleteTarget.name}" from the team? They will no longer appear on the public Team page.`
            : ''
        }
        confirmLabel="Remove Member"
        busy={deleting}
        onConfirm={confirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </AdminLayout>
  );
}

export default AdminTeam;
