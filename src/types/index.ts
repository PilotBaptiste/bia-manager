export type UserRole = "superadmin" | "coordinateur" | "pilote" | "gerant" | "parent";

export interface Profile {
  id: string;
  email: string;
  nom: string;
  prenom: string;
  telephone: string | null;
  roles: UserRole[];
  etablissement_id: string | null;
  etablissement_ids: string[];
  actif: boolean;
  created_at: string;
  updated_at: string;
  etablissement?: Etablissement;
}

export interface Etablissement {
  id: string;
  nom: string;
  adresse: string | null;
  ville: string | null;
  code_postal: string | null;
  telephone: string | null;
  email: string | null;
  contact_nom: string | null;
  contact_prenom: string | null;
  actif: boolean;
  created_at: string;
  code_inscription: string | null;
  nb_eleves_attendus: number | null;
  /** Un tiers règle l'inscription de tous les élèves de l'établissement. */
  prise_en_charge?: boolean;
  prise_en_charge_financeur?: string | null;
  prise_en_charge_montant?: number | null;
  /** Tarif propre à cet établissement. Null = le prix du club s'applique. */
  prix_inscription?: number | null;
}

export interface Annee {
  id: string;
  label: string;
  date_debut: string;
  date_fin: string;
  active: boolean;
}

export interface PrixHeureLigne {
  prix: number;
  date: string; // ISO date
  note?: string;
}

export interface Aeronef {
  id: string;
  immatriculation: string;
  type_aeronef: string;
  nb_places_eleves: number;
  prix_heure: number;
  actif: boolean;
  prix_heure_historique?: PrixHeureLigne[];
  /** Appareil classé ULM : il ne porte que des vols 3 (module vol3_ulm). */
  est_ulm?: boolean;
}

export interface Eleve {
  id: string;
  nom: string;
  prenom: string;
  date_naissance: string;
  lieu_naissance: string;
  etablissement_id: string;
  classe: string;
  annee_id: string;
  parent_id: string | null;
  parent_nom: string;
  parent_prenom: string;
  parent_email: string;
  parent_telephone: string;
  // Second parent (familles séparées) : facultatif
  parent2_id: string | null;
  parent2_nom: string | null;
  parent2_prenom: string | null;
  parent2_email: string | null;
  parent2_telephone: string | null;
  paiement_effectue: boolean;
  paiement_mode: string | null;
  paiement_montant: number | null;
  paiement_date: string | null;
  attestation_signee: boolean;
  attestation_url: string | null;
  attestation_date: string | null;
  attestation_parent_signataire: string | null;
  bia_passe: boolean;
  bia_resultat: string | null;
  bia_mention: string | null;
  bia_date: string | null;
  vol1_effectue: boolean;
  vol1_skippe: boolean;
  vol1_temps_minutes: number | null;
  vol2_autorise: boolean;
  vol2_effectue: boolean;
  vol2_refuse: boolean;
  vol2_temps_minutes: number | null;
  adresse: string | null;
  vol1_numero_aerogest: string | null;
  vol2_numero_aerogest: string | null;
  vol3_autorise?: boolean;
  vol3_effectue?: boolean;
  vol3_refuse?: boolean;
  vol3_temps_minutes?: number | null;
  vol3_numero_aerogest?: string | null;
  commentaires: string | null;
  archive: boolean;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
  etablissement?: Etablissement;
}

export interface Creneau {
  id: string;
  pilote_id: string;
  aeronef_id: string;
  annee_id: string;
  etablissement_id: string | null;
  date_vol: string;
  heure_debut: string;
  heure_fin: string;
  places_disponibles: number;
  statut: string;
  notes_pilote: string | null;
  created_at: string;
  updated_at: string;
  pilote?: Profile;
  aeronef?: Aeronef;
  etablissement?: Etablissement;
  reservations?: Reservation[];
}

export interface Reservation {
  id: string;
  creneau_id: string;
  eleve_id: string;
  type_vol: 1 | 2;
  statut: string;
  eleve?: Eleve;
  creneau?: Creneau;
}

export interface VolEffectue {
  id: string;
  creneau_id: string;
  numero_aerogest: string;
  temps_vol_minutes: number;
  nb_eleves: number;
  prix_total: number;
  notes: string | null;
  poses?: Pose[];
}

/** Posé sur un autre terrain pendant un vol instructeur. */
export interface Pose {
  terrain: string;
  touches: number;
  complets: number;
}

export interface Cours {
  id: string;
  titre: string;
  description: string | null;
  matiere: string;
  type: "fichier" | "lien";
  fichier_path: string | null;
  fichier_nom: string | null;
  fichier_taille: number | null;
  url: string | null;
  ordre: number;
  publie: boolean;
  cree_par: string | null;
  created_at: string;
}

export interface Paiement {
  id: string;
  eleve_id: string | null;
  reference: string;
  montant: number;
  statut: "en_attente" | "paye" | "echoue" | "annule";
  checkout_id: string | null;
  payeur_email: string | null;
  paid_at: string | null;
  created_at: string;
}

/** Pièce d'identité déposée par la famille (module piece_identite). */
export interface PieceIdentite {
  id: string;
  eleve_id: string;
  /** 'eleve' = la pièce du candidat au BIA, 'parent' = celle du signataire. */
  titulaire: "eleve" | "parent";
  titulaire_nom: string | null;
  fichier_path: string;
  fichier_nom: string | null;
  fichier_taille: number | null;
  deposee_par: string | null;
  deposee_le: string;
}

export interface Parametre {
  id: string;
  cle: string;
  valeur: string;
  description: string | null;
}
