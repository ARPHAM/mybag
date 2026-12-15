"use client";

import { useMemo } from 'react';
import { Sparkles, ChefHat, AlertTriangle } from 'lucide-react';
import SaoButton from '@/app/components/SaoButton';
import { useI18n } from '@/lib/i18n';
import type { InventoryItem, Recipe } from '@/lib/types';

interface WhatToCookBannerProps {
  inventory: InventoryItem[];
  recipes: Recipe[];
  onCookRecipe: (recipe: Recipe) => void;
  onCookExpiringItems: (items: InventoryItem[]) => void;
}

export default function WhatToCookBanner({
  inventory,
  recipes,
  onCookRecipe,
  onCookExpiringItems,
}: WhatToCookBannerProps) {
  const { language } = useI18n();

  const { expiringItems, matchedRecipes } = useMemo(() => {
    const now = Date.now();
    const fiveDaysMs = 5 * 24 * 60 * 60 * 1000;

    const candidates = inventory
      .filter((item) => {
        if (item.category === 'spices' || item.category === 'utilities') return false;
        if ((Number(item.quantity) || 0) <= 0) return false;
        if (!item.expiryDate) return false;
        const expMs = new Date(item.expiryDate).getTime();
        return !isNaN(expMs) && expMs >= now - 24 * 60 * 60 * 1000 && expMs <= now + fiveDaysMs;
      })
      .sort((a, b) => new Date(a.expiryDate!).getTime() - new Date(b.expiryDate!).getTime());

    if (candidates.length === 0) {
      return { expiringItems: [], matchedRecipes: [] as { recipe: Recipe; rescued: string[] }[] };
    }

    const scored = recipes
      .map((recipe) => {
        const rescued: string[] = [];
        const ingText = (recipe.ingredients || []).join(' ').toLowerCase();
        for (const item of candidates) {
          const name = (item.name || '').trim().toLowerCase();
          if (name && (ingText.includes(name) || recipe.name.toLowerCase().includes(name))) {
            rescued.push(item.name);
          }
        }
        return { recipe, rescued };
      })
      .filter((entry) => entry.rescued.length > 0)
      .sort((a, b) => b.rescued.length - a.rescued.length)
      .slice(0, 3);

    return { expiringItems: candidates, matchedRecipes: scored };
  }, [inventory, recipes]);

  if (expiringItems.length === 0) return null;

  return (
    <div
      style={{
        marginBottom: 16,
        padding: '12px 14px',
        background: 'linear-gradient(135deg, rgba(255, 170, 0, 0.12), rgba(0, 240, 255, 0.08))',
        border: '1px solid rgba(255, 170, 0, 0.42)',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#ffcc66', fontWeight: 700, fontSize: '0.84rem' }}>
          <Sparkles size={15} />
          <span>
            {language === 'en'
              ? `What to cook today? (${expiringItems.length} items expiring soon)`
              : `Hôm nay ăn gì? (${expiringItems.length} nguyên liệu sắp hết hạn)`}
          </span>
        </div>
        <SaoButton
          type="button"
          variant="primary"
          onClick={() => onCookExpiringItems(expiringItems.slice(0, 4))}
          style={{ fontSize: '0.75rem', padding: '5px 10px' }}
        >
          <ChefHat size={13} />
          <span>{language === 'en' ? 'Quick Cook Expiring' : 'Nấu ngay đồ sắp hết hạn'}</span>
        </SaoButton>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
        {expiringItems.slice(0, 6).map((item) => (
          <span
            key={item.id}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              fontSize: '0.73rem',
              padding: '3px 8px',
              background: 'rgba(10, 25, 45, 0.72)',
              border: '1px solid rgba(255, 170, 0, 0.35)',
              color: '#ffe0a3',
            }}
          >
            <AlertTriangle size={11} color="#ffaa00" />
            {item.name} ({item.quantity} {item.unit})
          </span>
        ))}
      </div>

      {matchedRecipes.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
          {matchedRecipes.map(({ recipe, rescued }) => (
            <button
              key={recipe._id}
              type="button"
              onClick={() => onCookRecipe(recipe)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '6px 10px',
                background: 'rgba(0, 240, 255, 0.12)',
                border: '1px solid rgba(0, 240, 255, 0.4)',
                color: '#e2f8ff',
                fontSize: '0.76rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              <ChefHat size={13} color="#00f0ff" />
              <span>{recipe.name}</span>
              <span style={{ color: '#00ffaa', fontSize: '0.7rem' }}>({rescued.join(', ')})</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
