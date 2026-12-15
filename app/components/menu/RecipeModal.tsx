"use client";

import React, { useState, useEffect } from 'react';
import { Save } from 'lucide-react';
import SaoInput from '@/app/components/SaoInput';
import SaoButton from '@/app/components/SaoButton';
import { useI18n } from '@/lib/i18n';
import type { Recipe } from '@/lib/types';
import styles from './MenuModals.module.css';

export interface RecipeFormPayload {
  name: string;
  ingredients: string[];
  instructions?: string;
}

export interface RecipeModalProps {
  editingRecipe: Recipe | null;
  onSubmit: (payload: RecipeFormPayload) => void | Promise<void>;
  isSubmitting?: boolean;
}

export default function RecipeModal({
  editingRecipe,
  onSubmit,
  isSubmitting = false
}: RecipeModalProps) {
  const { t } = useI18n();
  const [name, setName] = useState(editingRecipe?.name || '');
  const [ingredients, setIngredients] = useState(editingRecipe ? editingRecipe.ingredients.join(', ') : '');
  const [instructions, setInstructions] = useState(editingRecipe?.instructions || '');

  useEffect(() => {
    setName(editingRecipe?.name || '');
    setIngredients(editingRecipe ? editingRecipe.ingredients.join(', ') : '');
    setInstructions(editingRecipe?.instructions || '');
  }, [editingRecipe]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmit({
      name: name.trim(),
      ingredients: ingredients.split(',').map(s => s.trim()).filter(Boolean),
      instructions: instructions ? instructions.trim() : undefined,
    });
  };

  return (
    <form onSubmit={handleSubmit}>
      <div className={styles.formGroup}>
        <label className={styles.formLabel}>{t('menu.recipeName')}</label>
        <SaoInput
          type="text"
          placeholder={t('menu.recipeNamePlaceholder')}
          value={name}
          onChange={e => setName(e.target.value)}
          required
        />
      </div>

      <div className={styles.formGroup}>
        <label className={styles.formLabel}>{t('menu.recipeIngredients')}</label>
        <SaoInput
          isTextarea
          placeholder={t('menu.recipeIngredientsPlaceholder')}
          rows={3}
          value={ingredients}
          onChange={e => setIngredients(e.target.value)}
          required
        />
      </div>

      <div className={styles.formGroup}>
        <label className={styles.formLabel}>{t('menu.recipeInstructions')}</label>
        <SaoInput
          isTextarea
          placeholder={t('menu.recipeInstructionsPlaceholder')}
          rows={3}
          value={instructions}
          onChange={e => setInstructions(e.target.value)}
        />
      </div>

      <div className={styles.modalFooter}>
        <SaoButton variant="primary" type="submit" loading={isSubmitting} style={{ width: '100%' }}>
          {!isSubmitting && <Save size={18} style={{ display: 'inline', marginRight: 8 }} />}
          {t('menu.saveRecipe')}
        </SaoButton>
      </div>
    </form>
  );
}
