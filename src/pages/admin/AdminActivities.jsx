import React, { useState, useEffect, useCallback } from 'react';
import { Plus, Pencil, Trash2, X, RefreshCw, Upload, Search } from 'lucide-react';
import AdminLayout from '../../components/admin/AdminLayout';
import ConfirmDialog from '../../components/admin/ConfirmDialog';
import { logoImg } from '../../assets/images';
import {
  fetchActivities,
  createActivity,
  updateActivity,
  deleteActivity,
  uploadImageToCloudinary,
} from '../../services/api';

const EMPTY_FORM = {
  title: '',
  description: '',
  longDescription: '',
  date: '',
  location: '',
  category: '',
  amountSpent: '',
  beneficiariesCount: '',
  volunteersCount: '',
  missionImpact: '',
  imagesText: '',
  featured: false,
  displayOrder: 0,
};

function AdminActivities() {
  const [activities, setActivities] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploadingImages, setUploadingImages] = useState(false);
  const [uploadStatus, setUploadStatus] = useState(null); // { type: 'info' | 'success' | 'error', text: string }

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const handleImageUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    setFormError('');
    setUploadingImages(true);
    setUploadStatus({ type: 'info', text: `Uploading 0 of ${files.length} photo(s)...` });
    const uploadedUrls = [];
    const failures = [];
    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        setUploadStatus({
          type: 'info',
          text: `Uploading ${i + 1} of ${files.length} photo(s)...`,
        });
        try {
          const url = await uploadImageToCloudinary(file, 'activities');
          uploadedUrls.push(url);
        } catch (err) {
          failures.push(`${file.name || 'photo'}: ${err?.message || 'upload failed'}`);
        }
      }

      if (uploadedUrls.length > 0) {
        setForm((prev) => {
          const existing = prev.imagesText.trim();
          const combined = existing
            ? `${existing}\n${uploadedUrls.join('\n')}`
            : uploadedUrls.join('\n');
          return { ...prev, imagesText: combined };
        });
      }

      if (failures.length > 0) {
        const msg = `Failed to upload ${failures.length} photo(s): ${failures.join('; ')}`;
        setUploadStatus({ type: 'error', text: msg });
        setFormError(msg);
      } else {
        setUploadStatus({
          type: 'success',
          text: `Uploaded ${uploadedUrls.length} photo(s) to Cloudinary. Tap Save to apply.`,
        });
      }
    } finally {
      setUploadingImages(false);
    }
  };

  useEffect(() => {
    document.title = 'Manage Activities | AMSS Admin';
  }, []);

  const loadActivities = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await fetchActivities();
      setActivities(data);
    } catch (err) {
      setError(err?.message || 'Failed to load activities.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadActivities();
  }, [loadActivities]);

  const openCreateModal = () => {
    setEditingItem(null);
    setForm({ ...EMPTY_FORM, displayOrder: activities.length });
    setFormError('');
    setUploadStatus(null);
    setModalOpen(true);
  };

  const openEditModal = (activity) => {
    setEditingItem(activity);
    setForm({
      title: activity.title || '',
      description: activity.description || '',
      longDescription: activity.longDescription || '',
      date: activity.date || '',
      location: activity.location || '',
      category: activity.category || '',
      amountSpent: activity.amountSpent || '',
      beneficiariesCount:
        activity.beneficiariesCount !== undefined ? String(activity.beneficiariesCount) : '',
      volunteersCount:
        activity.volunteersCount !== undefined ? String(activity.volunteersCount) : '',
      missionImpact: activity.missionImpact || '',
      imagesText: Array.isArray(activity.images) ? activity.images.join('\n') : '',
      featured: Boolean(activity.featured),
      displayOrder: typeof activity.displayOrder === 'number' ? activity.displayOrder : 0,
    });
    setFormError('');
    setUploadStatus(null);
    setModalOpen(true);
  };

  const closeModal = () => {
    if (saving || uploadingImages) return;
    setModalOpen(false);
    setEditingItem(null);
    setFormError('');
    setUploadStatus(null);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError('');
    setNotice('');

    if (!form.title.trim()) {
      setFormError('Activity title is required.');
      return;
    }
    if (!form.description.trim()) {
      setFormError('Short description is required.');
      return;
    }
    if (!form.date.trim()) {
      setFormError('Activity date is required.');
      return;
    }
    if (!form.location.trim()) {
      setFormError('Location is required.');
      return;
    }

    const images = form.imagesText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

    const payload = {
      title: form.title.trim(),
      description: form.description.trim(),
      longDescription: form.longDescription.trim(),
      date: form.date.trim(),
      location: form.location.trim(),
      category: form.category.trim(),
      amountSpent: form.amountSpent.trim(),
      beneficiariesCount:
        form.beneficiariesCount === '' ? undefined : Number(form.beneficiariesCount),
      volunteersCount: form.volunteersCount === '' ? undefined : Number(form.volunteersCount),
      missionImpact: form.missionImpact.trim(),
      images,
      featured: Boolean(form.featured),
      displayOrder: Number(form.displayOrder) || 0,
    };

    setSaving(true);
    try {
      if (editingItem) {
        await updateActivity(editingItem.id, payload);
        setNotice(`Updated activity "${payload.title}".`);
      } else {
        await createActivity(payload);
        setNotice(`Created activity "${payload.title}".`);
      }
      setModalOpen(false);
      setEditingItem(null);
      await loadActivities();
    } catch (err) {
      setFormError(err?.message || 'Unable to save activity.');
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
      await deleteActivity(deleteTarget.id);
      setNotice(`Deleted activity "${deleteTarget.title}".`);
      setDeleteTarget(null);
      await loadActivities();
    } catch (err) {
      setError(err?.message || 'Failed to delete activity.');
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredActivities = normalizedQuery
    ? activities.filter((a) =>
        [a.title, a.category, a.location, a.date, a.description, a.id]
          .filter(Boolean)
          .some((val) => String(val).toLowerCase().includes(normalizedQuery))
      )
    : activities;

  return (
    <AdminLayout title="Manage Activities">
      {error && (
        <div className="admin-alert admin-alert--error" role="alert">
          <span>{error}</span>
          <button
            type="button"
            className="admin-btn admin-btn--secondary admin-btn--sm"
            onClick={loadActivities}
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
            Activities ({normalizedQuery ? `${filteredActivities.length} of ${activities.length}` : activities.length})
          </h2>
          <button
            type="button"
            className="admin-btn admin-btn--primary"
            onClick={openCreateModal}
          >
            <Plus size={16} aria-hidden="true" />
            <span>Add Activity</span>
          </button>
        </div>

        {!loading && activities.length > 0 && (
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
              placeholder="Search by title, location, date, or category..."
              aria-label="Search activities"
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
          <div className="admin-loading">Loading activities...</div>
        ) : activities.length === 0 ? (
          <div className="admin-empty">
            No activities found. Click "Add Activity" to create the first record.
          </div>
        ) : filteredActivities.length === 0 ? (
          <div className="admin-empty">
            No activities match "{searchQuery}".
          </div>
        ) : (
          <div className="admin-table-wrap">
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Image</th>
                  <th>Title</th>
                  <th>Date</th>
                  <th>Location</th>
                  <th>Status</th>
                  <th>Order</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredActivities.map((activity) => (
                  <tr key={activity.id}>
                    <td>
                      <img
                        src={activity.images?.[0] || logoImg}
                        alt={activity.title}
                        className="admin-thumb"
                        onError={(e) => {
                          e.currentTarget.onerror = null;
                          e.currentTarget.src = logoImg;
                        }}
                      />
                    </td>
                    <td>
                      <strong>{activity.title}</strong>
                      {activity.category && (
                        <div className="admin-help">{activity.category}</div>
                      )}
                    </td>
                    <td>{activity.date}</td>
                    <td>{activity.location}</td>
                    <td>
                      {activity.featured ? (
                        <span className="admin-badge">Featured</span>
                      ) : (
                        <span className="admin-badge admin-badge--muted">Standard</span>
                      )}
                    </td>
                    <td>{activity.displayOrder ?? 0}</td>
                    <td>
                      <div className="admin-actions-cell">
                        <button
                          type="button"
                          className="admin-btn admin-btn--secondary admin-btn--sm"
                          onClick={() => openEditModal(activity)}
                          aria-label={`Edit ${activity.title}`}
                        >
                          <Pencil size={14} aria-hidden="true" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          className="admin-btn admin-btn--danger admin-btn--sm"
                          onClick={() => setDeleteTarget(activity)}
                          aria-label={`Delete ${activity.title}`}
                        >
                          <Trash2 size={14} aria-hidden="true" />
                          <span>Delete</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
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
          aria-labelledby="activity-modal-title"
          onClick={closeModal}
        >
          <div className="admin-modal" onClick={(e) => e.stopPropagation()}>
            <div className="admin-modal__header">
              <h2 id="activity-modal-title" className="admin-modal__title">
                {editingItem ? 'Edit Activity' : 'Create Activity'}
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
                  <div className="admin-form-group admin-form-group--full">
                    <label htmlFor="act-title" className="admin-label">
                      Title *
                    </label>
                    <input
                      id="act-title"
                      type="text"
                      className="admin-input"
                      value={form.title}
                      onChange={(e) => setForm({ ...form, title: e.target.value })}
                      required
                    />
                  </div>

                  <div className="admin-form-group">
                    <label htmlFor="act-date" className="admin-label">
                      Activity Date *
                    </label>
                    <input
                      id="act-date"
                      type="text"
                      className="admin-input"
                      placeholder="e.g. May 14, 2026"
                      value={form.date}
                      onChange={(e) => setForm({ ...form, date: e.target.value })}
                      required
                    />
                  </div>

                  <div className="admin-form-group">
                    <label htmlFor="act-location" className="admin-label">
                      Location *
                    </label>
                    <input
                      id="act-location"
                      type="text"
                      className="admin-input"
                      placeholder="e.g. Visakhapatnam, Andhra Pradesh"
                      value={form.location}
                      onChange={(e) => setForm({ ...form, location: e.target.value })}
                      required
                    />
                  </div>

                  <div className="admin-form-group admin-form-group--full">
                    <label htmlFor="act-desc" className="admin-label">
                      Short Description *
                    </label>
                    <textarea
                      id="act-desc"
                      className="admin-textarea"
                      value={form.description}
                      onChange={(e) => setForm({ ...form, description: e.target.value })}
                      required
                    />
                  </div>

                  <div className="admin-form-group admin-form-group--full">
                    <label htmlFor="act-long-desc" className="admin-label">
                      Full Overview (Long Description)
                    </label>
                    <textarea
                      id="act-long-desc"
                      className="admin-textarea"
                      value={form.longDescription}
                      onChange={(e) => setForm({ ...form, longDescription: e.target.value })}
                    />
                  </div>

                  <div className="admin-form-group">
                    <label htmlFor="act-category" className="admin-label">
                      Category
                    </label>
                    <select
                      id="act-category"
                      className="admin-select"
                      value={form.category}
                      onChange={(e) => setForm({ ...form, category: e.target.value })}
                    >
                      <option value="">None / General</option>
                      <option value="Medical Assistance">Medical Assistance</option>
                      <option value="Education Support">Education Support</option>
                      <option value="Food & Nutrition">Food & Nutrition</option>
                      <option value="Orphanage Support">Orphanage Support</option>
                      <option value="Community Service">Community Service</option>
                      <option value="Infrastructure Support">Infrastructure Support</option>
                    </select>
                  </div>

                  <div className="admin-form-group">
                    <label htmlFor="act-order" className="admin-label">
                      Display Order
                    </label>
                    <input
                      id="act-order"
                      type="number"
                      className="admin-input"
                      value={form.displayOrder}
                      onChange={(e) => setForm({ ...form, displayOrder: e.target.value })}
                    />
                  </div>

                  <div className="admin-form-group">
                    <label htmlFor="act-amount" className="admin-label">
                      Amount Spent
                    </label>
                    <input
                      id="act-amount"
                      type="text"
                      className="admin-input"
                      placeholder="e.g. ₹10,000"
                      value={form.amountSpent}
                      onChange={(e) => setForm({ ...form, amountSpent: e.target.value })}
                    />
                  </div>

                  <div className="admin-form-group">
                    <label htmlFor="act-beneficiaries" className="admin-label">
                      Beneficiaries Count
                    </label>
                    <input
                      id="act-beneficiaries"
                      type="number"
                      min="0"
                      className="admin-input"
                      value={form.beneficiariesCount}
                      onChange={(e) => setForm({ ...form, beneficiariesCount: e.target.value })}
                    />
                  </div>

                  <div className="admin-form-group">
                    <label htmlFor="act-volunteers" className="admin-label">
                      Volunteers Count
                    </label>
                    <input
                      id="act-volunteers"
                      type="number"
                      min="0"
                      className="admin-input"
                      value={form.volunteersCount}
                      onChange={(e) => setForm({ ...form, volunteersCount: e.target.value })}
                    />
                  </div>

                  <div className="admin-form-group" style={{ justifyContent: 'center' }}>
                    <label className="admin-checkbox-label">
                      <input
                        type="checkbox"
                        checked={form.featured}
                        onChange={(e) => setForm({ ...form, featured: e.target.checked })}
                      />
                      <span>Mark as Featured Activity</span>
                    </label>
                  </div>

                  <div className="admin-form-group admin-form-group--full">
                    <label htmlFor="act-impact" className="admin-label">
                      Mission Impact
                    </label>
                    <textarea
                      id="act-impact"
                      className="admin-textarea"
                      value={form.missionImpact}
                      onChange={(e) => setForm({ ...form, missionImpact: e.target.value })}
                    />
                  </div>

                  <div className="admin-form-group admin-form-group--full">
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                      <label htmlFor="act-images" className="admin-label">
                        Image Paths or URLs (one per line)
                      </label>
                      <label
                        className="admin-btn admin-btn--secondary admin-btn--sm"
                        style={{ cursor: uploadingImages ? 'not-allowed' : 'pointer', opacity: uploadingImages ? 0.6 : 1 }}
                      >
                        <Upload size={14} aria-hidden="true" />
                        <span>{uploadingImages ? 'Uploading...' : 'Upload Photo(s)'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          multiple
                          onChange={handleImageUpload}
                          disabled={uploadingImages || saving}
                          style={{ display: 'none' }}
                        />
                      </label>
                    </div>
                    <textarea
                      id="act-images"
                      className="admin-textarea"
                      placeholder="/images/activities/my-drive/cover.jpg"
                      value={form.imagesText}
                      onChange={(e) => setForm({ ...form, imagesText: e.target.value })}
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
                    {(() => {
                      const previewUrls = form.imagesText
                        .split('\n')
                        .map((s) => s.trim())
                        .filter(Boolean);
                      if (previewUrls.length === 0) return null;
                      return (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '8px' }}>
                          {previewUrls.map((url, idx) => (
                            <img
                              key={`${url}-${idx}`}
                              src={url}
                              alt={`Activity preview ${idx + 1}`}
                              className="admin-thumb"
                              onError={(e) => {
                                e.currentTarget.onerror = null;
                                e.currentTarget.src = logoImg;
                              }}
                            />
                          ))}
                        </div>
                      );
                    })()}
                    <span className="admin-help">
                      Click <strong>Upload Photo(s)</strong> to upload directly to Cloudinary, or
                      paste relative paths under <code>/images/...</code> / <code>https://</code>{' '}
                      URLs.
                    </span>
                  </div>
                </div>
              </div>

              <div className="admin-modal__footer">
                <button
                  type="button"
                  className="admin-btn admin-btn--secondary"
                  onClick={closeModal}
                  disabled={saving || uploadingImages}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="admin-btn admin-btn--primary"
                  disabled={saving || uploadingImages}
                >
                  {uploadingImages
                    ? 'Uploading Photo(s)...'
                    : saving
                      ? 'Saving...'
                      : editingItem
                        ? 'Save Changes'
                        : 'Create Activity'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Activity"
        message={
          deleteTarget
            ? `Are you sure you want to delete "${deleteTarget.title}"? It will be removed from the public website.`
            : ''
        }
        confirmLabel="Delete Activity"
        busy={deleting}
        onConfirm={confirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </AdminLayout>
  );
}

export default AdminActivities;
