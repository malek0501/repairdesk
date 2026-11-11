terraform {
  required_version = ">= 1.6"
  required_providers {
    azurerm = {
      source  = "hashicorp/azurerm"
      version = "~> 4.0"
    }
  }
  # State stays on this computer (infra/terraform/terraform.tfstate, never committed: see .gitignore).
  # It can move to an Azure storage account later if several people deploy.
}

provider "azurerm" {
  features {
    resource_group {
      # `terraform destroy` must not silently delete things created by hand in the same group
      prevent_deletion_if_contains_resources = true
    }
  }
  # Uses the `az login` session. Pass the subscription explicitly so a second account can never be hit by mistake.
  subscription_id = var.subscription_id
  # Student subscriptions cannot register every resource provider: only register what this config uses.
  resource_provider_registrations = "core"
}
