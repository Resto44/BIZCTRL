import React, { createContext, useCallback, useContext, useEffect, useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/api/supabaseClient';
import { useAuth } from '@/lib/AuthContext';
import { useRole } from '@/lib/RoleContext';
import { useTenant } from '@/lib/TenantContext';
import { useLanguage } from '@/lib/LanguageContext';
import {
  DEFAULT_WORKSPACE_CUSTOMIZATION,
  getProductCustomFields,
  getWorkspaceLabel,
  isProductFieldRequired,
  isProductFieldVisible,
  mergeWorkspaceCustomization,
  normalizeWorkspaceCustomization,
} from '@/lib/workspaceCustomization';

const defaultWorkspace = {
  configuration: DEFAULT_WORKSPACE_CUSTOMIZATION,
  isLoading: false,
  isSaving: false,
  error: null,
  canCustomize: false,
  saveConfiguration: async () => {},
  saveBusinessConfiguration: async () => {},
  savePatch: async () => {},
  restoreDefaults: async () => {},
  label: (value) => value,
  isProductFieldVisible: () => true,
  isProductFieldRequired: () => false,
  productCustomFields: [],
};

const WorkspaceCustomizationContext = createContext(
  /** @type {typeof defaultWorkspace | ReturnType<typeof useWorkspaceValue>} */ (defaultWorkspace),
);

function getWorkspacePayload(row) {
  const settings = row?.settings && typeof row.settings === 'object' && !Array.isArray(row.settings)
    ? row.settings
    : {};
  return normalizeWorkspaceCustomization(settings.workspace_customization);
}

function useWorkspaceValue() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const { setLang, setRegionalPreferences } = useLanguage();
  const { can, role } = useRole();
  const { activeRestaurant } = useTenant();
  const restaurantId = activeRestaurant?.id || null;
  const queryKey = useMemo(() => ['workspace-customization', restaurantId], [restaurantId]);

  const configurationQuery = useQuery({
    queryKey,
    enabled: Boolean(restaurantId),
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('org_settings')
        .select('organization_id, settings, updated_at')
        .eq('organization_id', restaurantId)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  const membershipQuery = useQuery({
    queryKey: ['workspace-customization-membership', restaurantId, user?.id],
    enabled: Boolean(restaurantId && user?.id && role !== 'owner'),
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('erp_memberships')
        .select('role, permissions, status')
        .eq('restaurant_id', restaurantId)
        .eq('user_id', user.id)
        .eq('status', 'approved')
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  useEffect(() => {
    if (!restaurantId) return undefined;
    const channel = supabase
      .channel(`workspace-customization-${restaurantId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'org_settings', filter: `organization_id=eq.${restaurantId}` },
        () => queryClient.invalidateQueries({ queryKey }),
      )
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [queryClient, queryKey, restaurantId]);

  const configuration = useMemo(
    () => getWorkspacePayload(configurationQuery.data),
    [configurationQuery.data],
  );

  useEffect(() => {
    if (!configurationQuery.data) return;
    setLang(configuration.regional.language);
    setRegionalPreferences(configuration.regional);
  }, [configuration, configurationQuery.data, setLang, setRegionalPreferences]);

  const saveMutation = useMutation({
    /** @param {typeof DEFAULT_WORKSPACE_CUSTOMIZATION | ReturnType<typeof normalizeWorkspaceCustomization>} nextConfiguration */
    mutationFn: async (nextConfiguration) => {
      if (!restaurantId) throw new Error('Select an organization before changing workspace customization.');
      const payload = normalizeWorkspaceCustomization(nextConfiguration);
      const { data, error } = await supabase.rpc('erp_update_workspace_customization', {
        p_restaurant_id: restaurantId,
        p_customization: payload,
      });
      if (error) throw error;
      return data;
    },
    onSuccess: (data) => {
      queryClient.setQueryData(queryKey, {
        organization_id: restaurantId,
        settings: data?.settings || { workspace_customization: data || DEFAULT_WORKSPACE_CUSTOMIZATION },
        updated_at: data?.updated_at || new Date().toISOString(),
      });
      queryClient.invalidateQueries({ queryKey: ['dashboard-customization', restaurantId] });
    },
  });

  const businessSaveMutation = useMutation({
    /** @param {{template: string, configuration: Partial<typeof DEFAULT_WORKSPACE_CUSTOMIZATION>}} change */
    mutationFn: async ({ template, configuration: nextConfiguration }) => {
      if (!restaurantId) throw new Error('Select an organization before changing its business template.');
      const payload = normalizeWorkspaceCustomization(nextConfiguration);
      const { data, error } = await supabase.rpc('erp_update_business_workspace', {
        p_restaurant_id: restaurantId,
        p_business_mode: template,
        p_customization: payload,
      });
      if (error) throw error;
      return data;
    },
    onSuccess: (data, variables) => {
      queryClient.setQueryData(queryKey, {
        organization_id: restaurantId,
        settings: data?.settings || { workspace_customization: data || DEFAULT_WORKSPACE_CUSTOMIZATION },
        updated_at: data?.updated_at || new Date().toISOString(),
      });
      queryClient.setQueriesData({ queryKey: ['restaurants'] }, (current) => (
        Array.isArray(current)
          ? current.map((restaurant) => restaurant?.id === restaurantId
            ? { ...restaurant, business_mode: variables.template }
            : restaurant)
          : current
      ));
      queryClient.invalidateQueries({ queryKey: ['restaurants'] });
      queryClient.invalidateQueries({ queryKey: ['portal-identity'] });
      queryClient.invalidateQueries({ queryKey: ['dashboard-customization', restaurantId] });
    },
  });

  const saveConfiguration = useCallback(
    (nextConfiguration) => saveMutation.mutateAsync(nextConfiguration),
    [saveMutation],
  );
  const saveBusinessConfiguration = useCallback(
    (template, nextConfiguration) => businessSaveMutation.mutateAsync({ template, configuration: nextConfiguration }),
    [businessSaveMutation],
  );
  const savePatch = useCallback(
    (patch) => saveMutation.mutateAsync(mergeWorkspaceCustomization(configuration, patch)),
    [configuration, saveMutation],
  );
  const restoreDefaults = useCallback(
    () => saveMutation.mutateAsync(DEFAULT_WORKSPACE_CUSTOMIZATION),
    [saveMutation],
  );

  const membershipPermissions = membershipQuery.data?.permissions || {};
  const canCustomize = role === 'owner'
    || can?.manageDashboardCustomization === true
    || membershipQuery.data?.role === 'owner'
    || membershipPermissions.manageDashboardCustomization === true;

  const value = useMemo(() => ({
    configuration,
    isLoading: configurationQuery.isLoading,
    isSaving: saveMutation.isPending || businessSaveMutation.isPending,
    error: configurationQuery.error || saveMutation.error || businessSaveMutation.error || membershipQuery.error || null,
    canCustomize,
    saveConfiguration,
    saveBusinessConfiguration,
    savePatch,
    restoreDefaults,
    label: (value) => getWorkspaceLabel(configuration, value),
    isProductFieldVisible: (field) => isProductFieldVisible(configuration, field),
    isProductFieldRequired: (field) => isProductFieldRequired(configuration, field),
    productCustomFields: getProductCustomFields(configuration),
  }), [businessSaveMutation.error, businessSaveMutation.isPending, canCustomize, configuration, configurationQuery.error, configurationQuery.isLoading, membershipQuery.error, restoreDefaults, saveBusinessConfiguration, saveConfiguration, saveMutation.error, saveMutation.isPending, savePatch]);

  return value;
}

export function WorkspaceCustomizationProvider({ children }) {
  const value = useWorkspaceValue();
  return (
    <WorkspaceCustomizationContext.Provider value={value}>
      {children}
    </WorkspaceCustomizationContext.Provider>
  );
}

export function useWorkspaceCustomization() {
  return useContext(WorkspaceCustomizationContext);
}
