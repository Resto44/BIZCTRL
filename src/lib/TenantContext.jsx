import { RESTAURANT_FIELDS } from '@/lib/restaurantFields';
import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { supabase } from '@/api/supabaseClient';
import { useAuth } from '@/lib/AuthContext';
import { useRole, ROLES } from '@/lib/RoleContext';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { withPortalReadDeadline } from '@/lib/portalReadDeadline';

const asRecordArray = (value) => Array.isArray(value) ? value.filter(Boolean) : [];

const TenantContext = createContext({
  restaurants: [], loadingRestaurants: false, activeRestaurant: null, activeRestaurantId: null,
  setActiveRestaurant: (_id) => {}, branches: [], allBranches: [], createRestaurant: async (_data) => /** @type {{id:string,name:string}|null} */ (null),
  updateRestaurant: async (_id, _data) => /** @type {{id:string,name:string}|null} */ (null), updateRestaurantBranches: async (_branches) => {}, refetchRestaurants: () => {},
  orgId: '', orgFilter: {}, restaurantFilter: null, ownerFilter: null, restaurantLoadError: null,
  isEmployee: false, isCustomer: false, isSponsor: false,
  managerBranch: null, managerBranchObject: null, isManager: false, isBranchScoped: false,
  portalIdentity: null, loadingPortalIdentity: false, portalIdentityError: null, refetchPortalIdentity: () => {},
});

export function TenantProvider({ children }) {
  const { user, isLoadingAuth } = useAuth();
  const queryClient = useQueryClient();

  // Active restaurant id stored in localStorage per user
  const [activeRestaurantId, setActiveRestaurantIdRaw] = useState(() =>
    localStorage.getItem(`rc_restaurant_${user?.email || 'default'}`) || null
  );

  // Role, store and branch are returned by erp_get_session_context().
  const normalizedRole = (() => {
    const r = (user?.role || '').toLowerCase();
    if (r === ROLES.GENERAL_MANAGER) return ROLES.MANAGER;
    if ([ROLES.OWNER, ROLES.MANAGER, ROLES.EMPLOYEE, ROLES.SUPPLIER].includes(r)) return r;
    return ROLES.EMPLOYEE; // deny data access until a recognized role is available
  })();
  const isOwner = normalizedRole === ROLES.OWNER;
  const isManager = normalizedRole === ROLES.MANAGER;
  const isEmployee = normalizedRole === ROLES.EMPLOYEE;
  const isBranchScoped = isManager || isEmployee;
  const isCustomer = normalizedRole === ROLES.CUSTOMER;
  const isSponsor = normalizedRole === ROLES.SPONSOR;

  const { data: restaurantsData, isLoading: loadingRestaurants, error: restaurantLoadError, refetch: refetchRestaurants } = useQuery({
    queryKey: ['restaurants', user?.id, user?.role],
    queryFn: () => withPortalReadDeadline((async () => {
      if (!user?.id) return [];

      // Owners resolve their approved canonical memberships. This keeps the
      // tenant switcher membership-backed if multi-store ownership is enabled
      // later, without recovering scope from email or browser storage.
      if (isOwner) {
        // The RPC derives ownership from auth.uid() and approved membership.
        // During the phased rollout only a missing RPC uses the old RLS path.
        const owned = await supabase.rpc('erp_owner_restaurants');
        if (!owned.error) return asRecordArray(owned.data);
        if (owned.error.code !== 'PGRST202') throw owned.error;
        const { data: memberships, error: membershipError } = await supabase
          .from('erp_memberships')
          .select('restaurant_id')
          .eq('user_id', user.id)
          .eq('role', ROLES.OWNER)
          .eq('status', 'approved');
        if (membershipError) throw membershipError;
        const ids = [...new Set(asRecordArray(memberships).map(item => item.restaurant_id).filter(Boolean))];
        if (!ids.length) return [];
        const { data, error } = await supabase.from('restaurants').select('*').in('id', ids);
        if (error) throw error;
        return data || [];
      }

      // Every non-owner portal resolves one approved canonical membership.
      const restaurantId = user?.restaurant_id;
      if (restaurantId) {
        const { data, error } = await supabase
          .from('restaurants')
          .select('id,org_id,name,logo_url,address,currency,timezone,is_active,created_by,business_mode,business_type,org_code,subscription_plan,is_initialized')
          .eq('id', restaurantId)
          .limit(1);
        if (error) throw error;
        return data || [];
      }

      return [];
    })(), 9000, 'ERP_RESTAURANTS_TIMEOUT'),
    retry: 0,
    enabled: !!user?.id && !isLoadingAuth,
    staleTime: 60000,
  });
  const restaurants = asRecordArray(restaurantsData);

  // Auto-select the first valid restaurant if none is selected.
  useEffect(() => {
    const firstRestaurant = restaurants.at(0);
    if (firstRestaurant?.id && !activeRestaurantId) {
      setActiveRestaurantIdRaw(firstRestaurant.id);
    }
  }, [restaurants, activeRestaurantId]);

  const activeRestaurant = restaurants.find(r => r.id === activeRestaurantId) || restaurants.at(0) || null;

  const {
    data: portalIdentityData,
    isLoading: loadingPortalIdentity,
    error: portalIdentityError,
    refetch: refetchPortalIdentity,
  } = useQuery({
    queryKey: ['portal-identity', user?.id, activeRestaurant?.id],
    queryFn: () => withPortalReadDeadline((async () => {
      if (!activeRestaurant?.id) return null;
      const { data, error } = await supabase.rpc('erp_get_authenticated_portal_identity', {
        p_restaurant_id: activeRestaurant.id,
      });
      if (error) throw error;
      return asRecordArray(data).at(0) || null;
    })(), 9000, 'ERP_IDENTITY_TIMEOUT'),
    retry: 0,
    enabled: !!user?.id && !!activeRestaurant?.id && !isLoadingAuth,
    staleTime: 60000,
  });
  const portalIdentity = portalIdentityData || null;

  const setActiveRestaurant = useCallback((id) => {
    setActiveRestaurantIdRaw(id);
    localStorage.setItem(`rc_restaurant_${user?.email || 'default'}`, id);
    // Invalidate all data queries when switching restaurant
    queryClient.invalidateQueries();
  }, [user?.email, queryClient]);

  // Load branches from the branches table (not from JSON column)
  const { data: branchesFromDBData } = useQuery({
    queryKey: ['branches', activeRestaurant?.id, user?.id, isOwner, user?.branch_id],
    queryFn: async () => {
      if (!activeRestaurant?.id || (!isOwner && !user?.branch_id)) return [];
      let request = supabase
        .from('branches')
        .select('id, name, branch_key, location, city, phone, manager_name, is_active, restaurant_id')
        .eq('restaurant_id', activeRestaurant.id);
      if (!isOwner) request = request.eq('id', user.branch_id);
      const { data, error } = await withPortalReadDeadline(request.order('name'), 9000, 'ERP_BRANCHES_TIMEOUT');
      if (error) return [];
      return asRecordArray(data).map(b => ({
        ...b,
        key: b.branch_key,
        label: b.name,
      }));
    },
    enabled: !!activeRestaurant?.id,
    staleTime: 60000,
  });
  const branchesFromDB = asRecordArray(branchesFromDBData);

  // Also parse branches from active restaurant JSON column (for backward compat)
  const branchesFromJSON = React.useMemo(() => {
    if (!isOwner || !activeRestaurant?.branches) return [];
    try {
      const parsed = typeof activeRestaurant.branches === 'string'
        ? JSON.parse(activeRestaurant.branches)
        : activeRestaurant.branches;
      return Array.isArray(parsed) ? parsed : [];
    } catch { return []; }
  }, [activeRestaurant, isOwner]);

  // Merge canonical database branches with legacy JSON metadata. Database rows remain
  // authoritative for identity and active status, while legacy metadata stays available.
  const allBranches = React.useMemo(() => {
    // A legacy label is never authority for access to an unassigned branch.
    if (!isOwner) return branchesFromDB.filter(row => user?.branch_id && row.id === user.branch_id)
      .map(row => ({ ...row, key: row.branch_key, label: row.name }));
    const legacyByKey = new Map(
      branchesFromJSON
        .filter(branch => branch?.key || branch?.branch_key)
        .map(branch => [branch.key || branch.branch_key, branch]),
    );
    const databaseKeys = new Set();
    const databaseBranches = branchesFromDB.map((branch) => {
      const key = branch.branch_key || branch.key;
      const legacy = legacyByKey.get(key) || {};
      databaseKeys.add(key);
      return {
        ...legacy,
        ...branch,
        key,
        label: branch.name || legacy.label || key,
        address: branch.location || legacy.address || '',
        city: branch.city || legacy.city || '',
        phone: branch.phone || legacy.phone || '',
        manager_name: branch.manager_name || legacy.manager_name || '',
      };
    });

    // Canonical rows are authoritative. One old branch may be present in both
    // metadata sources (sometimes with a renamed key); never render it twice.
    // Historical JSON-only branches remain visible, but only once per key/UUID.
    const databaseIds = new Set(databaseBranches.map(branch => String(branch.id || '')).filter(Boolean));
    const seenLegacyKeys = new Set(databaseKeys);
    const seenLegacyIds = new Set(databaseIds);
    const legacyOnly = branchesFromJSON.filter(branch => {
      const key = String(branch?.key || branch?.branch_key || '').trim();
      const id = String(branch?.id || '').trim();
      if (!key || seenLegacyKeys.has(key) || (id && seenLegacyIds.has(id))) return false;
      seenLegacyKeys.add(key);
      if (id) seenLegacyIds.add(id);
      return true;
    });
    return [...databaseBranches, ...legacyOnly];
  }, [branchesFromDB, branchesFromJSON, isOwner, user?.branch_id]);
  const branches = allBranches.filter(b => b.is_active !== false);

  // Keep branch selectors, dashboards, and invitation flows synchronized when a
  // branch changes in another active client.
  useEffect(() => {
    if (!activeRestaurant?.id) return undefined;

    const restaurantId = activeRestaurant.id;
    const channel = supabase
      .channel(`tenant-branches-${restaurantId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'branches', filter: `restaurant_id=eq.${restaurantId}` },
        () => {
          // Branch table events do not mutate restaurant identity. Avoid a second
          // membership/restaurant lookup for every stock or branch update.
          queryClient.invalidateQueries({ queryKey: ['branches', restaurantId] });
        },
      )
      .subscribe();

    return () => { void supabase.removeChannel(channel); };
  }, [activeRestaurant?.id, queryClient]);

  const createRestaurant = useCallback(async (data) => {
    const { data: r, error } = await supabase
      .from('restaurants')
      .insert({ ...data, org_id: user.email, created_by: user.email })
      .select(RESTAURANT_FIELDS)
      .single();
    if (error) throw error;
    refetchRestaurants();
    return r;
  }, [user?.email, refetchRestaurants]);

  const updateRestaurant = useCallback(async (id, data) => {
    const { data: r, error } = await supabase
      .from('restaurants')
      .update({ ...data, updated_date: new Date().toISOString() })
      .eq('id', id)
      .select(RESTAURANT_FIELDS)
      .single();
    if (error) throw error;
    refetchRestaurants();
    queryClient.invalidateQueries({ queryKey: ['restaurants'] });
    return r;
  }, [refetchRestaurants, queryClient]);

  const updateRestaurantBranches = useCallback(async (branchesArr) => {
    if (!activeRestaurant?.id) {
      throw new Error('Select a business before managing branches.');
    }

    const restaurantId = activeRestaurant.id;
    const now = new Date().toISOString();
    const normalizedBranches = (branchesArr || []).map((branch) => {
      const key = String(branch?.key || branch?.branch_key || '').trim();
      const label = String(branch?.label || branch?.name || key).trim();
      if (!key || !label) {
        throw new Error('Every branch needs a name and unique branch key.');
      }
      return {
        ...branch,
        key,
        label,
        address: branch?.address ?? branch?.location ?? '',
        is_active: branch?.is_active !== false,
      };
    });

    const branchKeys = normalizedBranches.map(branch => branch.key);
    if (new Set(branchKeys).size !== branchKeys.length) {
      throw new Error('Branch keys must be unique within a business.');
    }

    const { data: existingBranches, error: existingError } = await supabase
      .from('branches')
      .select('id, branch_key')
      .eq('restaurant_id', restaurantId);
    if (existingError) throw existingError;

    const existingByKey = new Map((existingBranches || []).map(branch => [branch.branch_key, branch]));
    const desiredKeys = new Set(branchKeys);
    const toBranchPayload = (branch, includeCreatedBy = false) => ({
      restaurant_id: restaurantId,
      branch_key: branch.key,
      name: branch.label,
      location: branch.address || branch.location || null,
      city: branch.city || null,
      phone: branch.phone || null,
      manager_name: branch.manager_name || null,
      is_active: branch.is_active !== false,
      business_mode: branch.business_mode || activeRestaurant.business_mode || null,
      updated_date: now,
      ...(includeCreatedBy ? { created_by: user?.email || null } : {}),
    });

    const inserts = normalizedBranches.filter(branch => !existingByKey.has(branch.key));
    if (inserts.length > 0) {
      const { error } = await supabase
        .from('branches')
        .insert(inserts.map(branch => toBranchPayload(branch, true)));
      if (error) throw error;
    }

    const updates = normalizedBranches.filter(branch => existingByKey.has(branch.key));
    await Promise.all(updates.map(async (branch) => {
      const { error } = await supabase
        .from('branches')
        .update(toBranchPayload(branch))
        .eq('id', existingByKey.get(branch.key).id)
        .eq('restaurant_id', restaurantId);
      if (error) throw error;
    }));

    const deleteIds = (existingBranches || [])
      .filter(branch => !desiredKeys.has(branch.branch_key))
      .map(branch => branch.id);
    if (deleteIds.length > 0) {
      const { error } = await supabase
        .from('branches')
        .delete()
        .in('id', deleteIds);
      if (error) throw error;
    }

    // Retain the legacy restaurant JSON for existing consumers while the canonical
    // branches table drives all current reads and secure invitation RPCs.
    await updateRestaurant(restaurantId, { branches: JSON.stringify(normalizedBranches) });
    await queryClient.invalidateQueries({ queryKey: ['branches', restaurantId] });
    await queryClient.invalidateQueries({ queryKey: ['restaurants'] });
  }, [activeRestaurant, queryClient, updateRestaurant, user?.email]);

  // org_id filter for all data queries — always scope to current user's org
  const orgFilter = { org_id: user?.email || '' };
  const restaurantFilter = activeRestaurant
    ? { org_id: user?.email || '', restaurant_id: activeRestaurant.id }
    : null;

  // Branch isolation for all staff roles
  const isStaffRole = [ROLES.MANAGER, ROLES.EMPLOYEE].includes(normalizedRole);

  // Prefer the legacy branch key, but preserve the canonical branch UUID when
  // the key is absent on an assigned Branch Manager profile.
  const assignedBranch = isStaffRole ? (user?.branch_id || null) : null;
  const managerBranchObject = React.useMemo(() => {
    if (!isBranchScoped || !assignedBranch) return null;
    return branches.find((branch) =>
      branch.id === user?.branch_id ||
      branch.key === user?.branch ||
      branch.branch_key === user?.branch,
    ) || null;
  }, [assignedBranch, branches, isBranchScoped, user?.branch, user?.branch_id]);

  // TENANT ISOLATION
  const ownerFilter = React.useMemo(() => {
    if (isStaffRole) {
      return { branch: assignedBranch || '__none__' };
    }
    if (isCustomer) {
      return { customer_email: user?.email || '__none__' };
    }
    return { created_by: user?.email || '__none__' };
  }, [user?.email, isStaffRole, isCustomer, assignedBranch]);

  // On user CHANGE (not initial mount), clear ALL cached queries and localStorage restaurant
  // selection to prevent cross-tenant data leaks.
  const prevEmailRef = React.useRef(undefined);
  React.useEffect(() => {
    const email = user?.email;
    if (prevEmailRef.current !== undefined && prevEmailRef.current !== email) {
      queryClient.removeQueries();
      if (prevEmailRef.current) {
        localStorage.removeItem(`rc_restaurant_${prevEmailRef.current}`);
      }
      setActiveRestaurantIdRaw(localStorage.getItem(`rc_restaurant_${email || 'default'}`) || null);
    }
    prevEmailRef.current = email;
  }, [user?.email, queryClient]);

  // For managers: restrict branches list to only their assigned branch
  const effectiveBranches = React.useMemo(() => {
    if (isBranchScoped && assignedBranch) {
      return branches.filter((branch) =>
        branch.id === user?.branch_id ||
        branch.key === user?.branch ||
        branch.branch_key === user?.branch ||
        branch.id === assignedBranch,
      );
    }
    return branches;
  }, [assignedBranch, branches, isBranchScoped, user?.branch, user?.branch_id]);

  return (
    <TenantContext.Provider value={{
      restaurants,
      loadingRestaurants: loadingRestaurants || isLoadingAuth,
    restaurantLoadError,
      activeRestaurant,
      activeRestaurantId: activeRestaurant?.id || null,
      setActiveRestaurant,
      branches: effectiveBranches,
      allBranches,
      createRestaurant,
      updateRestaurant,
      updateRestaurantBranches,
      refetchRestaurants,
      orgId: user?.email || '',
      orgFilter,
      restaurantFilter,
      ownerFilter,
      managerBranch: managerBranchObject?.key || managerBranchObject?.branch_key || assignedBranch,
      managerBranchObject,
      isManager,
      isBranchScoped,
      isEmployee,
      isCustomer,
      isSponsor,
      portalIdentity,
      loadingPortalIdentity,
      portalIdentityError,
      refetchPortalIdentity,
    }}>
      {children}
    </TenantContext.Provider>
  );
}

export function useTenant() {
  const ctx = useContext(TenantContext);
  return ctx;
}
