output "public_ip" {
  value = azurerm_public_ip.main.ip_address
}

output "site_address" {
  description = "Use this as SITE_ADDRESS until you have your own domain"
  value       = azurerm_public_ip.main.fqdn
}

output "ssh" {
  value = "ssh -i ~/.ssh/repairdesk ${var.admin_username}@${azurerm_public_ip.main.ip_address}"
}
