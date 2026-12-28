output "public_ip" {
  description = "Point the domain's DNS A record here."
  value       = aws_eip.server.public_ip
}

output "url" {
  value = "https://${var.domain_name}"
}

output "shell" {
  description = "Opens a shell without SSH (needs the AWS CLI's Session Manager plugin)."
  value       = "aws ssm start-session --region ${var.region} --target ${aws_instance.server.id}"
}
