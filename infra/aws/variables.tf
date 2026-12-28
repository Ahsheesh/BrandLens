variable "region" {
  description = "AWS region, for example ap-south-1 (Mumbai)."
  type        = string
  default     = "ap-south-1"
}

variable "instance_type" {
  description = "2 GB of memory is enough to build and run the app."
  type        = string
  default     = "t3.small"
}

variable "domain_name" {
  description = "Name the app is served under. Point its DNS A record at the public_ip output. HTTPS needs it."
  type        = string
  validation {
    condition     = can(regex("^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$", var.domain_name))
    error_message = "Give a lowercase host name such as demo.example.com, without https:// or a path."
  }
}

variable "repo_url" {
  description = "Public https address of this repository."
  type        = string
  validation {
    condition     = can(regex("^https://[A-Za-z0-9._/-]+$", var.repo_url))
    error_message = "Give a public https address with no user name or token in it."
  }
}

variable "git_ref" {
  description = "Commit, tag or branch to run. A commit id says exactly what is running."
  type        = string
  validation {
    condition     = can(regex("^[A-Za-z0-9][A-Za-z0-9._/-]*$", var.git_ref))
    error_message = "Give a commit id, tag or branch name."
  }
}

variable "lifetime_hours" {
  description = "The server deletes itself after this many hours. 0 keeps it until you destroy it."
  type        = number
  default     = 24
  validation {
    condition     = var.lifetime_hours >= 0 && floor(var.lifetime_hours) == var.lifetime_hours
    error_message = "Give a whole number of hours, or 0."
  }
}
